import { useMemo, useState } from "react";
import { Button } from "../../../shared/ui/Button/index.js";
import { Input } from "../../../shared/ui/Input/index.js";
import { DialogClose, DialogFooter } from "../../../shared/ui/Dialog/index.js";
import { localInstant, resolveMinute, serverNow, viewingZone } from "../schedule-time.js";
import { useRemaining } from "../use-remaining.js";

interface Props {
  sample: { now: string; receivedAt: number };
  disabled: boolean;
  onSchedule: (iso: string) => void;
}

export function ReleaseMinute(props: Props) {
  const zone = viewingZone();
  return <Selection key={zone} zone={zone} {...props} />;
}

function Selection({ sample, disabled, onSchedule, zone }: Props & { zone: string }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [choice, setChoice] = useState("");
  const [consent, setConsent] = useState(false);

  const matches = useMemo(() => resolveMinute(date, time), [date, time]);
  const selected =
    matches?.length === 1 ? matches[0] : matches?.find((match) => match.iso === choice);
  const remaining = useRemaining(sample, selected?.iso);
  const problem =
    !date || !time
      ? undefined
      : !matches
        ? "Enter a valid calendar date and minute."
        : !matches.length
          ? "This minute does not exist in this time zone. Choose another time."
          : selected && remaining <= 0
            ? "Choose a future minute according to server time."
            : undefined;
  const reset = () => {
    setConsent(false);
    setChoice("");
  };
  return (
    <>
      <fieldset className="grid gap-3" disabled={disabled}>
        <legend className="mb-2 text-sm font-medium">Local time · {zone}</legend>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="grid gap-1">
            Date
            <Input
              type="date"
              value={date}
              required
              aria-invalid={!!problem}
              aria-describedby={problem ? "minute-error" : undefined}
              onChange={(event) => {
                reset();
                setDate(event.target.value);
              }}
            />
          </label>
          <label className="grid gap-1">
            Time
            <Input
              type="time"
              value={time}
              required
              step={60}
              aria-invalid={!!problem}
              aria-describedby={problem ? "minute-error" : undefined}
              onChange={(event) => {
                reset();
                setTime(event.target.value);
              }}
            />
          </label>
        </div>
        {matches && matches.length > 1 && (
          <fieldset className="grid gap-1 text-sm">
            <legend>This minute occurs twice. Choose an offset.</legend>
            {matches.map((match) => (
              <label key={match.iso} className="flex items-center gap-2">
                <input
                  className="accent-primary"
                  type="radio"
                  name="offset"
                  value={match.iso}
                  checked={choice === match.iso}
                  onChange={() => {
                    setConsent(false);
                    setChoice(match.iso);
                  }}
                />
                {match.offset} · {match.utc}
              </label>
            ))}
          </fieldset>
        )}
        {problem && (
          <p className="text-sm text-destructive" role="alert" id="minute-error">
            {problem}
          </p>
        )}
        <div className="grid gap-1 rounded-md bg-muted p-3 text-sm" aria-live="polite">
          {selected ? (
            <>
              <strong>{localInstant(selected.iso)}</strong>
              <span>{selected.utc}</span>
            </>
          ) : (
            "Choose a future date and time to review the UTC instant."
          )}
        </div>
        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="mt-1 accent-primary"
            disabled={!selected || !!problem}
            checked={consent && !problem}
            onChange={(event) => setConsent(event.target.checked)}
          />
          I authorize publication of the latest saved draft at execution, including later saves.
        </label>
      </fieldset>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button
          disabled={disabled || !selected || !!problem || !consent}
          onClick={() => {
            if (
              !selected ||
              !consent ||
              viewingZone() !== zone ||
              Date.parse(selected.iso) <= serverNow(sample)
            ) {
              reset();
              return;
            }
            onSchedule(selected.iso);
          }}
        >
          Confirm schedule
        </Button>
      </DialogFooter>
    </>
  );
}
