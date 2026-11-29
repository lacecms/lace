## MODIFIED Requirements

### Requirement: Public SDK normalizes safe client transport

The SDK SHALL accept an absolute HTTP(S) API base URL with or without a trailing
slash and preserve an intentional path prefix when forming public API URLs. It
SHALL use an injected fetch implementation when provided and otherwise the
runtime global fetch. Each request SHALL apply the SDK's stable user-agent when
the runtime permits that header, and SHALL combine a configured timeout with a
caller-supplied abort signal without discarding either cancellation cause.

For published JSON reads, the SDK SHALL apply cancellation from the start of
each HTTP request through consumption of its complete response body, including
non-success error envelopes and every build-export page. The SDK SHALL start a
fresh `timeoutMs` budget for each HTTP request in a paginated operation or an
export restart. An omitted `timeoutMs` SHALL leave these requests without an SDK
deadline while honoring any caller signal. The first cancellation source SHALL
determine the typed failure. The SDK SHALL interrupt pending body reads and
release request-owned timers and abort subscriptions after completion,
cancellation, or failure.

#### Scenario: An API runs beneath a base path

- **WHEN** a client is configured with `https://cms.example/lace` or
  `https://cms.example/lace/`
- **THEN** its public-content and media URLs retain `/lace/` exactly once before
  `/api/v1/public/`

#### Scenario: A timed-out request is cancelled

- **WHEN** a published JSON request exceeds its configured timeout while waiting
  for headers or while reading a successful response or error envelope
- **THEN** the SDK aborts the request and any pending body read and rejects with
  `LaceTimeoutError`

#### Scenario: A caller cancels an in-flight request

- **WHEN** a caller signal aborts first, while a published JSON request is
  awaiting headers or still consuming the body
- **THEN** the SDK stops the request and any pending body read and rejects with
  `LaceTransportError` carrying the caller signal's reason as its cause

#### Scenario: A build-export continuation stalls

- **WHEN** the first page of a build export completes within its timeout and a
  continuation returns headers promptly but outlives its own timeout while
  streaming the body
- **THEN** the SDK rejects with `LaceTimeoutError`, yields no assembled export,
  and makes no further requests for that traversal

#### Scenario: A published JSON response finishes within its deadline

- **WHEN** a complete valid response arrives before cancellation
- **THEN** the SDK returns the validated result, releases the response body and
  request cancellation resources, and a later caller abort or elapsed deadline
  has no effect on the completed request
