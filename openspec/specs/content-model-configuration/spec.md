# content-model-configuration Specification

## Purpose

Defines the portable content-model configuration contract that lets a Lace
installation describe typed pages and collections with deterministic public
routes and configuration identity hashes.

## Requirements

### Requirement: Typed, stable content-model definitions
The system SHALL let configuration code define page and collection models with
stable lowercase kebab-case keys, a positive integer version, optional display
label and description, typed field descriptors, allowed block-type keys, an
optional explicit `renamedFrom` key, and the optional temporary
synchronization hints `removedFields` (root field keys or nested schema paths)
and `removedBlocks` (block types). A model field MAY declare a field-level
`renamedFrom` hint naming its former sibling field key. A page SHALL contain one fixed path; a collection SHALL
contain one route pattern. The configuration result SHALL preserve field value
inference, reject malformed definitions, reject duplicate model keys and
duplicate `renamedFrom` sources, and reject every allowed block type not
present in the supplied block registry. It SHALL reject a field rename hint
that names the field's own key, a configured sibling field key, or a former key that
another field of the same sibling map also names. It SHALL reject a
`removedFields` entry that is not a valid root key or nested schema path, is
repeated after normalization, is a configured field address, or is a field
rename source, and a `removedBlocks` entry that is not a valid block
type, is repeated, or is an allowed block type of the model. A removed block
type need not be registered. All `renamedFrom`, `removedFields` and
`removedBlocks` values SHALL be treated as temporary metadata for an explicit
later synchronization and SHALL NOT infer a rename or removal when absent.

#### Scenario: Define typed page and collection models
- **WHEN** configuration code defines a valid page and collection with field
  descriptors and allowed blocks that are registered
- **THEN** their inferred field value shapes, kind, version, route form, and
  allowed block types are retained in the normalized configuration

#### Scenario: Reject an unstable model identity
- **WHEN** a model has an empty or non-kebab-case key, a non-positive or
  non-integer version, an invalid `renamedFrom` key, a repeated current or former
  key, or an allowed block type absent from the registry
- **THEN** configuration normalization fails before application startup

#### Scenario: Reject contradictory synchronization hints
- **WHEN** a model field is renamed from its own key or from another configured
  field, two fields name the same former key, a `removedFields` entry is still
  configured or is also a rename source, or a `removedBlocks` entry is still
  allowed
- **THEN** configuration normalization fails and names the model and the hint

#### Scenario: Accept hints for a field and a block type that left the registry
- **WHEN** a model renames one field, lists one former field in
  `removedFields`, and lists in `removedBlocks` a block type that is no longer
  registered
- **THEN** configuration normalization succeeds and the runtime model carries
  the hints

### Requirement: Models accept an optional sidebar icon
Page, collection, and global definitions SHALL accept an optional `icon`
string. Its value SHALL be one of the case-sensitive names `book-open`,
`calendar-days`, `file-text`, `globe`, `house`, `images`, `layers`, `menu`,
`newspaper`, `settings`, `tags`, or `users`, or exactly one emoji sequence
recognized by the release's pinned Unicode emoji data. The input SHALL fit
within 64 UTF-16 code units. Normalization SHALL preserve accepted strings
exactly and omit `icon` when it is absent. Invalid values SHALL produce a
configuration diagnostic naming the model and its `icon` option.

#### Scenario: Each model kind can specify a sidebar icon
- **WHEN** configuration defines a page with `icon: "house"`, a collection
  with `icon: "newspaper"`, and a global with `icon: "🧭"`
- **THEN** all three icons are present as strings in their normalized model
  definitions and serializable model metadata

#### Scenario: An emoji sequence is one icon
- **WHEN** the configured string is `"👩‍💻"`, `"⚙️"`, `"👍🏽"`, or `"🇮🇹"`
- **THEN** the same complete emoji sequence is carried as a single icon

#### Scenario: Invalid values fail configuration normalization
- **WHEN** a model supplies an unknown name such as `"setings"`, an unsupported
  Lucide name, an empty string, two emoji, an emoji surrounded by text or
  whitespace, or a non-string value
- **THEN** the model fails validation with a diagnostic for its `icon` option
  with the same acceptance rules on Node and Cloudflare

### Requirement: Canonical page and collection routes
The system SHALL accept only canonical absolute page paths and collection route
patterns. A page path SHALL be fixed. A collection route SHALL contain exactly
one complete `:slug` segment and no other parameter segment. Paths and patterns
SHALL reject query strings, fragments, dot segments, duplicate slashes, and a
trailing slash other than the root path. The configuration SHALL reject duplicate
page paths, duplicate collection patterns, and a page path that matches a
collection route pattern.

#### Scenario: Normalize valid fixed and collection routes
- **WHEN** a page uses `/` or `/about` and a collection uses `/blog/:slug`
- **THEN** configuration retains those canonical paths and patterns

#### Scenario: Reject an ambiguous or unsafe route
- **WHEN** a path or pattern includes a query string, fragment, dot segment,
  duplicate slash, non-root trailing slash, missing slug placeholder, multiple
  slug placeholders, or another parameter segment
- **THEN** configuration normalization fails before application startup

#### Scenario: Reject a fixed-path collision visible in configuration
- **WHEN** two pages share a path, two collections share a pattern, or a page
  path matches a collection's slug route pattern
- **THEN** configuration normalization fails and identifies the conflicting
  model identities

### Requirement: Safe collection-route resolution
The system SHALL resolve a canonical collection route pattern with a submitted
slug only when the slug is lowercase ASCII letters or digits joined by single
hyphens and the resolved result remains a canonical absolute path. Resolution
SHALL substitute exactly the route's one slug segment and SHALL not interpret
the slug as another route segment, query string, fragment, or path traversal.

#### Scenario: Resolve a collection item path
- **WHEN** a collection route `/blog/:slug` is resolved with slug
  `release-notes`
- **THEN** the resolved public path is `/blog/release-notes`

#### Scenario: Reject an unsafe collection slug
- **WHEN** route resolution receives a slug with a slash, uppercase character,
  empty segment, query, fragment, or dot segment
- **THEN** resolution fails without producing a public path

### Requirement: Deterministic normalized configuration identity
The system SHALL return model and whole-configuration definitions as detached,
deeply readonly plain data. It SHALL provide a runtime projection containing
compiled field and block validators and a JSON admin/public projection that
contains only serializable configuration and block metadata. The public
projection SHALL provide deterministic structural and projection hashes for
every model and for the complete configuration using canonical JSON and the
portable SHA-256 contract. A model's structural hash SHALL be the hash of its
canonical structure: the model kind, key, version, fixed path or collection
route, ordered block allowlist, field definitions, and the definitions of its
allowed blocks, with the `label` and `description` display properties removed
only from the model, from each field definition, from each block definition,
and from each block field definition. Field keys, block field keys, and keys
inside default values SHALL be preserved even when they are named `label` or
`description`, `itemLabel` or `placeholder`. A list descriptor's optional `itemLabel` SHALL also be removed only at descriptor positions;
field keys and default-value keys named `itemLabel` SHALL remain structural.
The optional `placeholder` SHALL be removed only at descriptor positions, recursively in model fields, block data and block settings; placeholders SHALL remain in projection hashes. Field keys and default-value keys named `placeholder` SHALL remain structural. Configurations omitting placeholders SHALL retain their prior hashes.
Structural hashes SHALL exclude the root model `icon`, a collection's
`listOptions` and `listFields` presentation metadata, and the temporary
synchronization hints (`renamedFrom`
on a model or a field, `removedFields`, `removedBlocks`); projection hashes
SHALL include the complete serializable normalized definition, including
`icon`, `listOptions`, `listFields` and list `itemLabel`, except those hints. Normalized field definitions SHALL NOT
contain the field `renamedFrom` hint. Each runtime model SHALL carry its
temporary hints, its detached canonical structure and, when it differs from
the structural hash, the structural hash produced by the earlier rule that
removed every `label` and `description` key at any depth. None of these values
SHALL appear in the public projection or in any hash. Equal semantic
configurations SHALL produce equal hashes regardless of object insertion
order.

Each runtime model SHALL additionally carry an internal `publicProjectionHash`,
computed with the same canonical JSON and SHA-256 model projection inputs as
`projectionHash`, omitting the root model `icon` and the collection's root
`listOptions`. Labels, `listFields`, SEO mappings, blocks and consumer field
and default-value keys named `listOptions` or `icon` SHALL remain in that input.
The internal hash SHALL be excluded from the serializable projection and all
structural/full projection hash inputs. Models without an icon or nonempty
listOptions SHALL have equal public and full projection hashes. Configurations
omitting icons SHALL retain their prior hashes.
Runtime listQueryLimits SHALL remain separate from model definitions and all structural/full/public projection hash inputs; deploying the same model on Node or Cloudflare SHALL NOT cause a configuration hash or sync change solely due to search policy. Synchronization SHALL use the persisted public-identity baseline and legacy
proof rules in collection-query-options to decide public-state/build impact;
projection-only SHALL NOT by itself imply that all display changes skip builds.

#### Scenario: Ignore display-only changes in structural identity
- **WHEN** two otherwise identical model definitions differ only in model,
  field, or block label and description
- **THEN** their structural hashes match and their projection hashes differ

#### Scenario: Ignore list presentation in structural identity
- **WHEN** two otherwise identical collection definitions differ only in their
  `listFields`
- **THEN** their model and complete-configuration structural hashes match and
  their projection hashes differ, so synchronization treats the change as a
  projection-only update that needs no version increase

#### Scenario: Ignore temporary rename metadata in configuration identity
- **WHEN** two otherwise identical model definitions differ only by a valid
  `renamedFrom` hint
- **THEN** their model and complete-configuration structural and projection
  hashes match while the runtime model retains the hint for synchronization

#### Scenario: Ignore field and removal hints in configuration identity
- **WHEN** two otherwise identical model definitions differ only by a field
  `renamedFrom` hint, a `removedFields` list, or a `removedBlocks` list
- **THEN** their model and complete-configuration structural and projection
  hashes match, their public projections are equal and contain none of the
  hints, and the runtime model retains the hints for synchronization

#### Scenario: Detect a structural model change
- **WHEN** otherwise identical definitions differ in kind, version, fields,
  allowed blocks, block schema version or fields, fixed path, or collection route
- **THEN** their structural hashes differ

#### Scenario: Fields named like display metadata are structural
- **WHEN** two otherwise identical model definitions differ only in a field
  whose key is `description` or `label`, or in a block field with such a key
- **THEN** their structural hashes differ and the canonical structure contains
  that field

#### Scenario: Structural hash is stable for configurations without such keys
- **WHEN** a configuration has no field, block field, or default-value key
  named `label` or `description` and no descriptor placeholder
- **THEN** each model's structural hash equals the hash produced by the earlier
  rule and the runtime model carries no pre-change hash

#### Scenario: Project configuration for public metadata consumption
- **WHEN** a valid configuration including registered blocks is normalized
- **THEN** the runtime projection exposes compiled validators and each model's
  canonical structure while its JSON admin/public projection round-trips
  through JSON without functions, canonical structures, or pre-change hashes

#### Scenario: Detach normalized configuration from caller inputs
- **WHEN** caller-owned model, field-map, block-definition, block-key, or
  list-field containers are modified after configuration normalization
- **THEN** the normalized definitions, projections, and hashes remain unchanged
  and cannot be mutated through their returned values

#### Scenario: Placeholder changes only projection identity
- **WHEN** otherwise identical configurations differ only in a supported placeholder at any nested model or block data/settings leaf
- **THEN** their model and whole-configuration structural hashes match, their projection hashes differ and no version increase is required

#### Scenario: Content keys named placeholder stay structural
- **WHEN** a field key or a key inside a default value is named placeholder and its structure or value changes
- **THEN** the canonical structure retains it and the structural hash changes

#### Scenario: Query options change only projection identity
- **WHEN** sortableFields, filterableFields or searchableFields changes without a content schema change
- **THEN** projection hashes change, structural hashes and required model version remain unchanged, and synchronization reports a display-only change without content rewrites

#### Scenario: Query options preserve public identity
- **WHEN** a collection's only change is to enable, edit, reorder or remove listOptions
- **THEN** its full projection hash changes for a different normalized projection, its public-projection hash remains equal, and its structural hash and model version stay unchanged

#### Scenario: Public metadata remains part of public identity
- **WHEN** listOptions changes together with an SEO fallback mapping or model label
- **THEN** the public-projection hash changes while listOptions remains excluded only at the root collection descriptor

#### Scenario: Internal public identity preserves serialized hash compatibility
- **WHEN** an old configuration without listOptions is normalized with the new internal identity
- **THEN** prior structural/full projection hashes and serialized metadata are unchanged, the runtime public hash equals the model full projection hash, and no internal public hash is exposed through REST metadata

#### Scenario: Adding, switching or removing an icon changes display identity
- **WHEN** a model changes only its root `icon`, including adding it, switching
  between a name and an emoji, or removing it
- **THEN** the model and configuration full projection hashes change and the
  structural hashes, model version, and model public projection hash remain equal

#### Scenario: An icon-named content field remains structural
- **WHEN** only a field named `icon` or a default-value property named `icon`
  changes its structure or default value
- **THEN** the canonical structure retains that field or property and the
  change is reflected in the structural and public projection hashes

### Requirement: Collection list fields
The system SHALL let a collection definition declare an optional ordered
`listFields` array naming the model's own fields that entry lists display.
Each name SHALL identify a field declared by the same collection whose type is
text, textarea, number, boolean, select, date, datetime, or URL. Configuration
SHALL reject a non-array value, a non-string or unknown name, a duplicate name,
and a rich-text or media field before application startup. An omitted or empty
`listFields` SHALL normalize to no list fields and SHALL leave the normalized
model without a `listFields` property. The normalized collection and its JSON
admin/public projection SHALL retain the declared order. Page definitions SHALL
not carry list fields. Typed configuration code SHALL restrict `listFields`
names to the collection's declared field keys.

#### Scenario: Declare list fields on a collection
- **WHEN** a collection with `author` text and `category` select fields
  declares `listFields: ["category", "author"]`
- **THEN** the normalized collection and its JSON projection contain
  `listFields` `["category", "author"]` in that order

#### Scenario: Reject an invalid list field
- **WHEN** a collection's `listFields` names an undeclared field, repeats a
  name, or names a rich-text or media field
- **THEN** configuration normalization fails with a configuration error before
  application startup

#### Scenario: Omit empty list fields
- **WHEN** a collection omits `listFields` or declares an empty array
- **THEN** its normalized model has no `listFields` property and its hashes
  equal those of the same model without the option

### Requirement: Global models are route-less configuration singletons
The system SHALL let configuration code define a `global` model with
`defineGlobal`, accepting the same stable key, version, optional label and
description, typed fields, allowed block types and temporary synchronization
hints (`renamedFrom`, `removedFields`, `removedBlocks`) as a page, with the
same validation. A global SHALL have no path, route or `listFields`, and
configuration SHALL reject a global definition that supplies one of them.
Model keys SHALL be unique across pages, collections and globals, and a
`renamedFrom` source SHALL not repeat any configured key of any kind. A global
SHALL take part in no path or route collision check. The normalized model, the
runtime projection and the public projection SHALL carry `kind: "global"`, and
both the structural and projection hashes SHALL include the kind, so changing
a model's kind changes its structural hash.

#### Scenario: Define a global model
- **WHEN** configuration defines `defineGlobal({ key: "settings", version: 1, label: "Site settings", fields: { siteName: field.text({ required: true }) } })`
- **THEN** the normalized configuration contains a `global` model `settings`
  with that field, no path or route, and deterministic hashes

#### Scenario: Reject a key shared with another kind
- **WHEN** a page and a global both use the key `settings`
- **THEN** configuration normalization fails and names the duplicate key

#### Scenario: Reject routing options on a global
- **WHEN** a global definition supplies `path`, `route` or `listFields`
- **THEN** configuration normalization fails before application startup

#### Scenario: A kind change changes the structure
- **WHEN** two otherwise identical definitions with the same key are declared
  once as a page without blocks and fields and once as a global
- **THEN** their structural hashes differ

### Requirement: Routable models opt into the SEO system group
Configuration code SHALL be able to enable per-entry SEO metadata on a page or
collection that declares a route with `seo: true`, or with `seo: { description?, image? }` naming
fallback fields of the same model. `seo: false` or an absent option SHALL mean
SEO is disabled. A named `description` field SHALL exist on the model and be a
`text` or `textarea` field. A named `image` field SHALL exist and be a `media`
field. Configuration SHALL reject unknown keys in the object, a reference to
an undeclared field, a field of an incompatible type, and `seo` on a global or on a collection without a route.
The normalized model SHALL record an enabled group with its mapping. A model
without SEO SHALL carry no `seo` property, so existing models keep their
hashes. Whether SEO is enabled SHALL be part of the structural hash. The
fallback mapping SHALL be excluded from the structural hash and included in
the projection hash and the public projection, like `listFields`.

#### Scenario: Enable SEO with fallback fields
- **WHEN** a collection declares `fields: { excerpt: field.textarea(), cover: field.media() }` and `seo: { description: "excerpt", image: "cover" }`
- **THEN** the normalized model and its public projection carry SEO enabled
  with that mapping

#### Scenario: Enable SEO without a mapping
- **WHEN** a page declares `seo: true`
- **THEN** the normalized model carries SEO enabled with no fallback fields

#### Scenario: Reject an incompatible fallback field
- **WHEN** `seo.image` names a `text` field, or `seo.description` names a
  `media`, `richText` or undeclared field
- **THEN** configuration normalization fails and names the model and field

#### Scenario: Reject SEO on a global
- **WHEN** a global definition supplies `seo`
- **THEN** configuration normalization fails before application startup

#### Scenario: Enabling SEO is structural, the mapping is not
- **WHEN** two otherwise identical models differ only in `seo: true` versus no
  `seo`
- **THEN** their structural hashes differ
- **WHEN** two otherwise identical models with SEO enabled differ only in
  their fallback mapping
- **THEN** their structural hashes are equal and their projection hashes differ

#### Scenario: Models without SEO keep their hashes
- **WHEN** a model that declares no `seo` option is normalized
- **THEN** its structural and projection hashes equal those computed before
  the SEO option existed

#### Scenario: Reject SEO on a route-less collection
- **WHEN** a collection without a `route` supplies `seo: true`
- **THEN** configuration normalization fails before application startup and
  names the model

### Requirement: One global may declare site SEO defaults
A global SHALL be able to declare
`seoDefaults: { siteName, titleTemplate?, description?, image? }`. Each value
names a field of that global. `siteName`, `titleTemplate` and `description`
SHALL name `text` or `textarea` fields, and `image` SHALL name a `media`
field. Configuration SHALL reject a missing `siteName`, unknown keys, an
undeclared or incompatible field, `seoDefaults` on a page or collection, and a
second global that declares `seoDefaults`. `seoDefaults` SHALL be excluded
from the structural hash and included in the projection hash and the public
projection. No storage other than the global's own entry SHALL hold the
defaults.

#### Scenario: Declare site defaults on the settings global
- **WHEN** the `settings` global declares fields `siteName`, `titleTemplate`,
  `metaDescription` and `shareImage`, and
  `seoDefaults: { siteName: "siteName", titleTemplate: "titleTemplate", description: "metaDescription", image: "shareImage" }`
- **THEN** the normalized global and its public projection carry that mapping

#### Scenario: Reject two defaults globals
- **WHEN** two globals both declare `seoDefaults`
- **THEN** configuration normalization fails and names both model keys

#### Scenario: Reject defaults outside a global
- **WHEN** a page or collection declares `seoDefaults`
- **THEN** configuration normalization fails

#### Scenario: Changing the defaults mapping is projection-only
- **WHEN** a global's `seoDefaults` mapping changes and nothing else does
- **THEN** its structural hash is unchanged and its projection hash changes

### Requirement: Disabling SEO with stored data requires an explicit hint
A page or collection SHALL accept the temporary synchronization hint
`removedSeo: true`. Like the other hints, it SHALL be excluded from the
canonical structure, both hashes and the public projection. Configuration
SHALL reject `removedSeo` on a model that enables `seo` or on a global, and
any value other than `true`.

#### Scenario: Declare the hint after disabling SEO
- **WHEN** a collection that no longer declares `seo` declares `removedSeo: true`
- **THEN** normalization succeeds and its hashes equal those of the same model
  without the hint

#### Scenario: Reject the hint while SEO is enabled
- **WHEN** a model declares both `seo: true` and `removedSeo: true`
- **THEN** configuration normalization fails

### Requirement: Composite metadata and identity remain portable and compatible
Pages, collections and globals SHALL accept validated composites in their model
fields and block data. The runtime and public projections SHALL retain recursive
metadata. Structural identity SHALL exclude display labels/descriptions and list `itemLabel` at every
descriptor position and preserve child keys and all default-value keys, including
`label`, `description` and `itemLabel`. Nested display-only changes SHALL be projection-only.
Scalar-only configurations SHALL keep their hashes and encodings. Collection
listFields and SEO mappings SHALL remain restricted to their existing supported
root scalar fields; composites and nested paths SHALL be refused there.

#### Scenario: Nested display change
- **WHEN** only a group child's label or list item's description changes
- **THEN** the structural hash stays equal and the projection hash changes

#### Scenario: Content keys remain structural
- **WHEN** a child field named `label` or a default object property named `description` changes
- **THEN** the structural hash changes and the key remains in the canonical structure

#### Scenario: Scalar hash compatibility
- **WHEN** the scalar-only configuration fixtures are normalized
- **THEN** their canonical values, structural hashes and projection hashes remain unchanged

#### Scenario: Scalar-only presentation options
- **WHEN** listFields or an SEO fallback mapping names a group, list or nested path
- **THEN** configuration refuses the option before startup

### Requirement: Nested model synchronization hints use schema paths
Model field normalization SHALL accept `renamedFrom` on every named root or group child field, including group children reached through lists. It SHALL name a former sibling key, never a path or index. Internal rename mappings SHALL use root keys for root fields and absolute schema pointers for descendants. Model `removedFields` SHALL accept legacy root keys and absolute schema pointers whose named segments obey the field-key grammar and whose `*` segment selects every list item. `/links/*/legacy` SHALL select `legacy` in every group item of `links`; `/profile/legacy` SHALL select a group child. `/title` and `title` SHALL normalize to the same root address. An item itself SHALL NOT be a removal target.

Hints SHALL be temporary synchronization input, recursively absent from admin/public field metadata, runtime field descriptors, structural identity and projection identity; runtime model synchronization mappings SHALL retain them. Duplicate normalized paths, configured removal targets, shared rename sources within one sibling map, self-renames and rename-source/removal overlap SHALL fail before startup. Invalid path grammar, indices, misplaced wildcards and cross-parent rename paths SHALL be rejected. Removal paths SHALL be resolved against the paired baseline/configuration during planning; a valid path absent from the baseline SHALL be inert, while traversing a known non-container or using `*` at a known non-list SHALL be invalid.

Nested removal paths SHALL use configured ancestor names. The planner SHALL map renamed ancestors to baseline names before evaluating child hints. Overlapping ancestor/descendant removals SHALL be rejected as redundant; a removal below a renamed ancestor SHALL be permitted. Nested hints on a newly added ancestor SHALL be rejected because there is no former sibling context. Already-applied hints SHALL be inert under the existing baseline rules.

#### Scenario: Rename and remove in every list item
- **WHEN** `links` has group children `title` renamed from `headline` and omits `legacy`, and the model declares `removedFields: ["/links/*/legacy"]`
- **THEN** normalization retains the two synchronization paths, strips the child hint from all projected descriptors and leaves data/default keys intact

#### Scenario: Preserve root compatibility
- **WHEN** a model uses the existing root `renamedFrom` and `removedFields: ["legacy"]` syntax
- **THEN** its normalized hints and scalar configuration hashes remain compatible

#### Scenario: Reject ambiguous addresses
- **WHEN** hints use `/links/0/title`, `/links/*`, `profile.title`, a cross-parent rename, duplicate `title` and `/title` removals or a rename source also removed
- **THEN** normalization refuses the hints and names the offending path

#### Scenario: Parent and child rename
- **WHEN** `cards` is renamed from `links` and its child `title` is renamed from `headline`, with removal `/cards/*/legacy`
- **THEN** planning pairs the ancestors first and resolves both child operations against former `links` items

#### Scenario: Repeat with retained hints
- **WHEN** synchronization already applied those nested hints and an unrelated structural change is planned
- **THEN** the retained hints do not repeat the rewrite or cause a missing-source diagnostic

### Requirement: List item labels are projection-only metadata
Valid list `itemLabel` metadata SHALL survive runtime, admin and public metadata
projection in model fields and block data at any permitted depth. Adding,
changing or removing it SHALL change projection identity only, without a
model/block version bump, content migration or content write. Structural
canonicalization SHALL remove it only at list descriptor positions, preserving
field keys and default data named `itemLabel`. Configurations without this
option SHALL retain existing encodings and hashes.

#### Scenario: Display change inside block data
- **WHEN** a block's nested group-valued list changes itemLabel from title to caption without a version change
- **THEN** model and whole-configuration structural hashes remain equal, projection hashes change and synchronization accepts a projection-only update

#### Scenario: Preserve content keys
- **WHEN** a group child named itemLabel changes its constraints or a default object's itemLabel value changes
- **THEN** structural identity changes and those keys remain in the canonical structure

#### Scenario: Existing configuration compatibility
- **WHEN** scalar and composite fixtures without itemLabel are normalized
- **THEN** their existing hashes and metadata encodings remain unchanged

### Requirement: Form layout changes only presentation identity
Pages, collections and globals SHALL accept the portable sibling `layout` defined by field descriptors for their own field maps. Model system fields (title, slug and SEO), block envelope controls and other owners' fields SHALL NOT be valid references. Model, block data/settings and recursive group layouts SHALL survive runtime/admin/public metadata projection and affect model and complete-configuration projection hashes only. Structural canonicalization SHALL omit layout only at owner metadata positions; content field keys and default-value keys named `layout`, `settingsLayout`, `groups`, `mode` or `fields` SHALL remain structural. Layout edits SHALL require neither a model/block version bump nor content migration. Configurations omitting layout SHALL keep their previous encodings, structural and projection hashes. Caller mutations SHALL NOT affect normalized layouts or hashes.

#### Scenario: Reorganize a populated model
- **WHEN** only model, nested group or block data/settings layout metadata changes
- **THEN** structural hashes and canonical baselines stay equal while projection hashes change

#### Scenario: Reject a system-field reference
- **WHEN** a model layout references undeclared `title`, `slug` or `seo` system fields
- **THEN** configuration refuses the reference before startup

#### Scenario: Preserve content keys resembling metadata
- **WHEN** a declared field named `layout` or a default object's `settingsLayout` value changes
- **THEN** the key remains in canonical content structure and structural identity changes

#### Scenario: Preserve old hashes and detach metadata
- **WHEN** pre-layout fixtures are normalized or caller-owned layout arrays are mutated after normalization
- **THEN** old fixtures keep their pinned hashes and normalized layouts remain unchanged

### Requirement: Choice presentation changes only descriptor projection identity
Select `presentation` metadata SHALL contribute to projection identity and SHALL
be excluded from structural identity only at descriptor positions, recursively
through model fields, block data and declared scalar settings. Changing labels,
descriptions, diagrams or adding/removing the presentation SHALL NOT require a
model/block version increase or content rewrite. Synchronization SHALL retain
its existing published-version advancement and build-request/coalescing behavior.
Changing the option set or default SHALL retain existing structural rules.
Unopted configurations SHALL retain their previous projections and hashes.

Synchronization SHALL classify presentation-only changes as display changes and
apply existing baseline/concurrency guards. It SHALL preserve draft/published
values, revisions, audit fields and media references.
Content and default-value keys literally named `presentation`, `choices` or
`diagram` SHALL remain structural content rather than being recursively removed.

#### Scenario: Change schematic thumbnails on a populated model
- **WHEN** configuration changes only a nested select's card diagram and its label
- **THEN** the projection hash changes, structure hash and versions remain the
  same, and synchronization updates metadata without rewriting content, retaining
  its existing published-version advancement and build-request/coalescing behavior

#### Scenario: Preserve identically named content keys
- **WHEN** a group default contains a key named `presentation` and its value changes
- **THEN** the change remains structural even when a sibling descriptor has
  presentation metadata

#### Scenario: Stale presentation-only synchronization
- **WHEN** a presentation-only plan is applied after its synchronization baseline
  has changed
- **THEN** the existing concurrency guard rejects the stale plan without partial writes

### Requirement: Setting visibility affects projection identity only
Block-level `settingsVisibility` SHALL contribute to configuration projection
identity and be excluded from structural identity only at block-definition
positions. Identically named model/block data and default-value keys SHALL remain
structural. Adding, removing or changing visibility rules SHALL not require
model/block version increments or migrations, rewrite draft/published content,
or change revisions/audit/media references. Synchronization SHALL preserve its
existing published-version advancement and build-request/coalescing behavior
for projection updates, including admin-only metadata.
Unopted configurations SHALL retain previous hashes. Display-only synchronization
SHALL retain the existing baseline guards and fail stale plans without partial
writes on both runtimes. Setting options/defaults SHALL retain structural rules.

#### Scenario: Visibility-only synchronization
- **WHEN** a populated model changes only block-setting visibility metadata
- **THEN** its projection changes, its structure and stored snapshots remain identical, and synchronization retains its existing published-version and build-request behavior

#### Scenario: Preserve content with metadata-like keys
- **WHEN** content/default JSON named `settingsVisibility`, `setting` or `values` changes
- **THEN** the change retains its ordinary structural classification

#### Scenario: Stale visibility plan
- **WHEN** a visibility-only plan is applied after its baseline changed
- **THEN** synchronization rejects it without partial writes

### Requirement: Field visibility is structural model configuration
`definePage`, `defineCollection` and `defineGlobal` SHALL accept optional
model-level `visibility` over the model's own fields with the rules of the
`conditional-fields` capability; nested owners use their group or block data
declarations. Visibility at model, group and block-data positions SHALL be
part of configuration projection identity and of structural identity, because
it changes validation and published shape. Content and default values
containing a `visibility` key SHALL remain ordinary structural data. Any structural
visibility change SHALL require a model version increase. A block data
visibility change SHALL be a block definition change under the existing
block-version and migration rules. Block `settingsVisibility` SHALL remain
projection-only. Configurations without `visibility` SHALL retain previous
projection and structure hashes.

A global's `seoDefaults` SHALL NOT reference a field that is a visibility
target; normalization SHALL reject such a reference naming the global and
option. Model `seo` fallback fields, `listFields`, `listOptions` and group
`itemLabel` MAY name a conditional field; a hidden value behaves like an
absent one there.

#### Scenario: Model-level rule
- **WHEN** a page model declares `visibility: { heroVideo: { field: "heroKind", values: ["video"] } }` over its own fields and increases its version
- **THEN** the configuration loads and its structure hash differs from the same model without the rule

#### Scenario: Version increase required
- **WHEN** a populated model adds a visibility rule without increasing its version
- **THEN** configuration synchronization refuses the plan as for any structural change without a version increase

#### Scenario: Conditional SEO default rejected
- **WHEN** a global's `seoDefaults.siteName` names a text field that depends on a select
- **THEN** configuration fails before startup naming the global and `seoDefaults.siteName`

#### Scenario: Settings visibility unchanged
- **WHEN** only a block's `settingsVisibility` changes
- **THEN** structure identity is unchanged and synchronization follows the existing projection-only rules

### Requirement: Collections may omit their route
Configuration code SHALL be able to define a collection with `defineCollection`
without a `route`. A route-less collection SHALL accept every other collection
option (key, version, label, description, fields, allowed blocks, `listFields`,
`listOptions` and the synchronization hints) with the same validation as a
routed collection, and SHALL reject `seo`. A supplied `route` SHALL keep the
canonical route rules; an empty or otherwise invalid route SHALL still fail. A
route-less collection SHALL take part in no path or route collision check. The
normalized model, the runtime projection and the public projection SHALL carry
`kind: "collection"` and no `route`. Whether a collection has a route SHALL be
part of its structural hash, and a collection that declares a route SHALL keep
the hashes it had before route-less collections existed.

#### Scenario: Define a route-less collection
- **WHEN** configuration defines `defineCollection({ key: "testimonials", version: 1, fields: { quote: field.textarea({ required: true }) }, listFields: ["quote"] })`
- **THEN** the normalized configuration contains a `collection` model
  `testimonials` without a route, with its list fields and deterministic
  hashes

#### Scenario: Route-less collections never collide
- **WHEN** configuration defines two route-less collections and a page at `/`
- **THEN** normalization succeeds without a path or route collision

#### Scenario: Removing a route changes the structure
- **WHEN** two otherwise identical collections differ only in `route: "/cv/:slug"`
  versus no route
- **THEN** their structural hashes differ

#### Scenario: Routed collections keep their hashes
- **WHEN** a collection that declares `route: "/blog/:slug"` is normalized
- **THEN** its structural and projection hashes equal those computed before
  route-less collections existed

### Requirement: Runtime trash retention policy

`lace.config.ts` SHALL accept optional `trash.retentionDays` as a positive safe whole number of days that yields a representable deadline, or null to disable automatic entry cleanup. An omitted setting SHALL default to 30. Policy changes alone SHALL NOT alter model, public projection or schema hashes or trigger migration or rebuild. Both runtimes SHALL reject invalid values with a diagnostic identifying the setting.

#### Scenario: Configuration defaults and pause
- **WHEN** a site omits trash, supplies an empty trash object, sets seven days or explicitly sets null
- **THEN** effective retention is respectively 30, 30, 7 or disabled with identical model projections

#### Scenario: Unsafe interval
- **WHEN** a site sets zero, a negative number, a fraction, a string or an overflowing deadline
- **THEN** configuration fails before admitting deletions or running maintenance
