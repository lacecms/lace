## ADDED Requirements

### Requirement: Draft submission accepts the server's stable block key formats

Before submitting a complete draft, the editor SHALL apply the same stable block key format rule as the server's ordered block aggregate validation. The editor SHALL accept canonical ULIDs and valid named keys on existing blocks, preserve those keys in the submitted blocks, and enforce uniqueness within the entry. A malformed or repeated key SHALL block submission and produce the corresponding block-level validation error.

#### Scenario: An imported gallery retains its named key after a playback edit

- **WHEN** a writer opens an imported gallery with key `media`, switches a video from Ambient to Player, and saves the draft
- **THEN** the editor submits the gallery with key `media` and the edited video with playback `player`

#### Scenario: A malformed key blocks draft submission

- **WHEN** a draft loaded by the editor contains a block with the malformed key `media_1` and a writer attempts to save
- **THEN** the editor reports an invalid-key error on that block and sends no save request

#### Scenario: A repeated named key blocks draft submission

- **WHEN** a draft loaded by the editor contains two blocks with the key `media` and a writer attempts to save
- **THEN** the editor reports a duplicate-key error on the repeated block and sends no save request
