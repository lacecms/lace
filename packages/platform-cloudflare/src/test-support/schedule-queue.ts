import type { D1Database } from "../d1/database.js";
import { vi } from "vitest";

export const enabledSchedules = {
  LACE_SCHEDULE_INTAKE_ENABLED: "true",
  LACE_SCHEDULE_PROCESSING_ENABLED: "true",
};
export function message(
  scheduleId: string,
  attempts = 1,
): import("../runtime/publication-queue.js").Delivery {
  return {
    body: { version: 1, type: "publication-schedule", scheduleId },
    attempts,
    ack: vi.fn(),
    retry: vi.fn(),
  };
}

export async function seedSchedules(db: D1Database, count: number, due = 100) {
  await db.batch([
    db
      .prepare(`with recursive seq(i) as (values(1) union all select i+1 from seq where i<?)
 insert into content_entries(id,model_key,created_by,created_at,updated_at)
 select 'entry-sp-'||i,'notes','admin',1,1 from seq`)
      .bind(count),
    db.prepare(`insert into content_snapshots (id,entry_id,revision,slug,title,fields_json,schema_version,created_at,updated_at,updated_by)
 select 'draft-'||id,id,1,id,'private draft','{}',12,1,1,created_by from content_entries where id like 'entry-sp-%'`),
    db.prepare(
      "update content_entries set draft_snapshot_id='draft-'||id where id like 'entry-sp-%'",
    ),
    db
      .prepare(`insert into entry_publication_schedules(entry_id,schedule_id,version,scheduler_id,requested_at,created_at,updated_at,operation,actor_id,request_key,input_digest,state,process_at,notify_at)
 select id,id,'v-'||id,created_by,?,1,1,'schedule',created_by,'private-key','digest','pending',?,? from content_entries where id like 'entry-sp-%'`)
      .bind(due, due, due),
  ]);
}
