## Why

[Lace CMS 1.0 audit, finding 6](page://page_422b3a21dfd08191b6efbf905d01ba3b)
showed that the public SDK can receive headers before its deadline and then wait
past the deadline for the body. The same gap lets a caller abort go unnoticed
while a published-content read or a build export is consuming its response.

## What Changes

- Keep the configured timeout and caller cancellation active until each JSON
  response body finishes. This covers published reads, every build-export page,
  and error envelopes.
- Surface expiration as `LaceTimeoutError` and caller cancellation as
  `LaceTransportError` with the caller's reason. Stop pending body reads and
  release request resources when the response succeeds, fails, or is cancelled.
- Verify the fix once locally against the built SDK with streamed responses and
  retain the observed results in the change's `verification.md`. The streaming
  check runs outside the recurring test suite and CI.

## Capabilities

### New Capabilities

### Modified Capabilities

- `public-sdk` defines the lifetime and failure semantics of cancellation for
  each published JSON HTTP response.

## Impact

This is one standalone audit follow-up for finding 6, outside the numbered
extensibility roadmap sessions. It follows the SDK boundary in
[architecture §13.1](../../../../docs/architecture/rendering.md#131-sdk-client)
and the accepted [public SDK contract](../../../specs/public-sdk/spec.md).

The change is confined to `@lacecms/sdk`'s published JSON client. It uses the
existing `timeoutMs`, `signal`, and error types. Thumbnail and draft preview
transports, REST endpoints, export format changes, and an overall deadline for
multi-page operations are outside the scope of this session.
