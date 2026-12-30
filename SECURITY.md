# Security reporting

## Supported scope

Windows beta source/preview, read-only project discovery, metadata analysis, diagnostic previews and task capacity estimates. It is not production cleanup software. No supported-version SLA or comprehensive audit is claimed.

If GitHub private vulnerability reporting is enabled on the repository, use the repository's private security advisory flow. If it is unavailable, file a generic issue requesting a verified private contact, with **no details of a vulnerability** or sensitive information. A private reporting address and response-time commitment have not been chosen.

Never post exploitable details, credentials/tokens, personal paths, local scope approval files, raw logs, private project source or proof of access to sensitive content in public issues.

For a private report, include version/artifact hash, the affected feature, impact and a minimal synthetic reproduction. Test only an authorized isolated environment. Do not access third-party data or bypass OS protections.

Maintainers should privately prioritize unintended mutation, permission/scope bypass, data leakage, reparse/link handling and unsafe state transitions; coordinate remediation and disclosure. This policy does not grant permission to test real user systems.
