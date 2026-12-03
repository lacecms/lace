#define _GNU_SOURCE
#include <errno.h>
#include <grp.h>
#include <signal.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

// This process alone reaps these children. Their PIDs cannot be reused until
// waitpid. Killing each direct child reparents its descendants here, including
// children that started another session, process group or subreaper.
static int kill_children(void) {
    FILE *children = fopen("/proc/thread-self/children", "r");
    if (children == NULL)
        return -1;

    int pid;
    while (fscanf(children, "%d", &pid) == 1) {
        if (pid <= 1 || (kill(pid, SIGKILL) < 0 && errno != ESRCH)) {
            fclose(children);
            return -1;
        }
    }
    return fclose(children);
}

int main(int argc, char **argv) {
    if (argc < 2 || geteuid() != 0 || access("/proc/thread-self/children", R_OK) < 0 ||
        prctl(PR_SET_CHILD_SUBREAPER, 1) < 0)
        return 125;

    sigset_t notices, original;
    sigemptyset(&notices);
    sigaddset(&notices, SIGCHLD);
    sigaddset(&notices, SIGTERM);
    sigaddset(&notices, SIGINT);
    if (sigprocmask(SIG_BLOCK, &notices, &original) < 0)
        return 125;

    pid_t job = fork();
    if (job < 0)
        return 125;
    if (job == 0) {
        if (sigprocmask(SIG_SETMASK, &original, NULL) < 0 || setgroups(0, NULL) < 0 ||
            setgid(1000) < 0 || setuid(1000) < 0 ||
            prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) < 0)
            _exit(125);
        execv(argv[1], argv + 1);
        _exit(125);
    }

    int job_status = 0;
    int cancelled = 0;
    int draining = 0;
    int attempts = 0;
    const struct timespec interval = {.tv_nsec = 10000000};
    for (;;) {
        int status;
        pid_t child;
        while ((child = waitpid(-1, &status, WNOHANG)) > 0) {
            if (child == job) {
                job_status = status;
                draining = 1;
            }
        }
        // ECHILD is the fence. Any failure to reach it tears down the executor
        // container instead of leaving it available to accept another job.
        if (child < 0 && errno == ECHILD)
            return cancelled || !WIFEXITED(job_status) ? 4 : WEXITSTATUS(job_status);
        if (child < 0 && errno != EINTR)
            return 125;
        if ((draining || cancelled) && (++attempts > 500 || kill_children() < 0))
            return 125;

        int notice = sigtimedwait(&notices, NULL, draining || cancelled ? &interval : NULL);
        if (notice == SIGTERM || notice == SIGINT)
            cancelled = 1;
        else if (notice < 0 && errno != EAGAIN && errno != EINTR)
            return 125;
    }
}
