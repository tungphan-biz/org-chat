/**
 * Stop accidental production packaging while native addons, third-party network
 * paths and provider sessions are being audited for Org-Chat.
 */
process.stderr.write('Org-Chat: production installer is blocked until privacy, native dependency and runtime QA acceptance. Use npm run build:org-chat for compile-only verification.\n');
process.exitCode = 2;
