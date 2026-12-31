# Project rules

Follow the [shared project rules](.standards/project-rules.md). Use this file for the product's local conventions.

- Write source comments in Simplified Chinese and use British English for English prose, identifiers, logs and new error messages
- Document every named function and exported declaration with a short description of its function, without a final full stop
- Split long functions by responsibility and use short functional comments for complex sections
- Keep guides and design decisions in the companion `Cerunite-docs` directory beside the workspace
- Define application error sentinels in `internal/model/apperrors` in cerunite-core, add structured context with `WithContext` or `WithResourceID`, and preserve `errors.Is` and `errors.As`
- Map errors at the protocol boundary and log each failure once without credentials, tokens or request bodies
- Do not use `fmt.Errorf`, ad hoc textual errors or business panics in new application code
- Use `TODO(issue-123): description` and `FIXME(issue-123): description` only with a real issue reference
- Preserve standard protocol names and wire fields such as `authorization_code`, `<InfoType>authorized</InfoType>`, `Content-Type` and third-party API identifiers
- Add no authorship, personal names, email attribution or generator signatures to first-party files
- Retain required third-party licence notices separately from first-party authorship
- Do not commit, push, tag, publish or create a pull request without an explicit request
- Keep the TypeScript SDK local and private until publication is requested
- Maintain the requested TypeScript and Go SDKs and add no further SDK languages without an explicit request
- Put new examples outside the repository by default, using independent modules and public APIs
- The existing workspace `support/integration-lab` is the explicitly authorised in-repository integration test workspace
- Existing example locations require a relocation review before further expansion
- Compare release notes and compatibility changes against the previous tag, recording the baseline when no tag is available
- The product is unreleased and has no requirement to preserve obsolete development routes or compatibility aliases
- Generated route declarations contain no attribution and are checked against the registered backend routes
