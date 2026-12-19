import { DatabaseSync } from "node:sqlite";
import { openLocalCloudflare } from "./d1-test-harness.js";

export async function openStore(runtime: "SQLite" | "D1") {
  if (runtime === "D1") {
    const { database, dispose } = await openLocalCloudflare({ migrate: false });
    return {
      batch: async (statements: readonly string[]) => {
        await database.batch(statements.map((sql) => database.prepare(sql)));
      },
      rows: async (sql: string) => (await database.prepare(sql).all()).results,
      dispose,
    };
  }

  const database = new DatabaseSync(":memory:");
  return {
    batch: async (statements: readonly string[]) => {
      database.exec("begin");
      try {
        for (const statement of statements) database.exec(statement);
        database.exec("commit");
      } catch (error) {
        database.exec("rollback");
        throw error;
      }
    },
    rows: async (sql: string) => database.prepare(sql).all(),
    dispose: () => database.close(),
  };
}

export const legacyContent = [
  `insert into user (id,name,email,role,created_at,updated_at)
    values ('admin','Admin','admin@lace.test','admin',1,1)`,
  `insert into content_models (key,kind,label,config_version,structure_hash,projection_hash,created_at,updated_at)
    values ('posts','collection','Posts',1,'s','p',1,1), ('home','page','Home',1,'s','p',1,1),
      ('settings','global','Settings',1,'s','p',1,1)`,
  `insert into content_entries (id,model_key,singleton_key,created_by,created_at,updated_at)
    values ('home','home',1,'admin',1,2), ('settings','settings',1,'admin',2,3),
      ('draft','posts',null,'admin',1,4), ('published','posts',null,'admin',1,5)`,
  `insert into content_snapshots (id,entry_id,revision,title,slug,fields_json,seo_json,schema_version,created_at,updated_at,updated_by)
    select id||'-draft',id,5,'Saved '||id,id,'{"body":"saved"}','{"title":"SEO"}',1,created_at,updated_at,'admin' from content_entries
    union all select id||'-public',id,3,'Published '||id,id,'{"body":"public"}',null,1,1,3,'admin'
    from content_entries where id in ('home','published')`,
  `update content_entries set draft_snapshot_id=id||'-draft',
    published_snapshot_id=case when id in ('home','published') then id||'-public' end`,
  `insert into published_routes (path,entry_id,snapshot_id,updated_at)
    values ('/','home','home-public',1), ('/posts/published','published','published-public',3)`,
  `insert into media (id,storage_key,filename,mime_type,size,metadata_json,status,created_by,created_at,updated_at)
    values ('asset','key','image.png','image/png',1,'{}','active','admin',1,1)`,
  `insert into content_blocks (snapshot_id,block_key,block_type,position,schema_version,data_json,created_at,updated_at,hidden)
    values ('draft-draft','hero','image',1,1,'{"media":"asset"}',1,2,1)`,
  `insert into content_media_references (snapshot_id,source_key,field_path,media_id,created_at)
    values ('draft-draft','hero','/media','asset',1)`,
  `insert into content_entry_link_references (snapshot_id,source_key,area,field_path,target_entry_id,delivered,purpose)
    values ('draft-draft','$fields','fields','/related','published',1,'reference'),
      ('published-draft','$fields','fields','/link','draft',0,'url')`,
  `insert into published_state (singleton_key,version,updated_at) values (1,7,5)`,
  `insert into site_builds (id,reason,status,target_version,published_snapshot_id,requested_by,requested_at)
    values ('build','publication','pending',7,'published-public','admin',5)`,
  `insert into outbox_events (id,type,payload_json,available_at,created_at) values ('event','site.build.requested','{}',6,5)`,
  `insert into publication_groups (id,actor_id,model_key,request_key,fingerprint,created_at,due_at)
    values ('pg','admin','posts','pg-key','hash',1,2)`,
  `insert into publication_group_items (group_id,entry_id,ordinal,label,revision)
    values ('pg','draft',0,'Saved draft',5)`,
];

export const work = [
  `insert into entry_trash_reviews (id,actor_id,action,model_key,total,graph_revision,created_at,expires_at)
    values ('review','admin','move','posts',1,4,10,20)`,
  `insert into entry_trash_review_items (review_id,entry_id,ordinal,model_key,title,revision,published_snapshot_id,impact_json)
    values ('review','draft',0,'posts','Saved draft',5,null,'{}')`,
  `insert into entry_trash_review_sources
    (review_id,target_entry_id,source_entry_id,snapshot_id,kind,phase,locations_hash,usage_count,delivered_count)
    values ('review','draft','published','published-draft','url-link','draft','hash',1,0)`,
  `insert into entry_trash_groups (id,actor_id,review_id,action,request_key,fingerprint,total,graph_revision,created_at,due_at)
    values ('group','admin','review','move','request','fingerprint',1,4,11,11)`,
  `insert into entry_trash_group_items (group_id,entry_id,ordinal,model_key,title,revision)
    values ('group','draft',0,'posts','Saved draft',5)`,
];
