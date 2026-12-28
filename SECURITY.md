# Security policy

## Reporting a vulnerability

Please **do not open a public GitHub issue** containing an exploit, credentials, customer data, session cookies, or private keys. Use GitHub's **Report a vulnerability** / private vulnerability reporting feature for this repository if enabled. If that option is unavailable, open a non-sensitive issue asking maintainers for a private contact channel, without publishing technical details.

Include affected version/commit, impact, reproduction steps using synthetic data, and suggested mitigation. Do not probe other people's accounts or services.

## Supported versions

There is currently no published security support or response-time commitment. Check repository releases and advisories for current information.

## Before making the repository public

Review both the working tree and Git history for secrets and personal data. Removing a file in a new commit does not remove it from old commits. Rotate any exposed credentials, assess history cleanup separately, and review build artifacts and release attachments. See [.github/ORGCHAT_RELEASE_CHECKLIST.md](./.github/ORGCHAT_RELEASE_CHECKLIST.md).
