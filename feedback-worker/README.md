# Helm feedback

**Help → Send Feedback…** and the speech bubble beside Settings open the same
dialog. A configured release sends the message to the Cloudflare Worker. The
Worker creates a [public GitHub issue](https://github.com/chase-codes/helm/issues?q=is%3Aissue+label%3Afeedback)
with the `feedback` label and either `bug` or `enhancement`. Customers can send
without signing into GitHub. This flow does not collect automatic crash reports.

## First deployment

Use a private terminal on macOS with Node 22 or newer, Bash, OpenSSL and
GitHub CLI signed into an account that can manage Actions secrets for
`chase-codes/helm`. The repository already has the `feedback` label.

1. [Create a fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new?name=Helm%20feedback%20worker&target_name=chase-codes&expires_in=365&issues=write).
   Choose **Only select repositories → chase-codes/helm**. Grant **Issues →
   Read and write** and leave all other optional permissions off. Set an expiry
   of at most a year and record a reminder to renew it.
2. From the repository root, run the following commands.

   ```sh
   npm --prefix feedback-worker ci
   npm --prefix feedback-worker run setup
   ```

3. Authorize Wrangler in the browser if prompted. Paste the token at the
   hidden Terminal prompt. If this is your first Worker, Cloudflare may ask
   you to choose a workers.dev subdomain.

Setup checks GitHub Issues read access, generates a client key, and gives
Wrangler both secrets in a temporary owner-only file. Wrangler provisions
the `RATE` KV namespace and may write its ID back to `wrangler.toml`. You can
omit that local ID on future deploys. The script waits up to five minutes
for HTTPS to serve the feedback route, then sends an empty JSON object
to the new endpoint and checks that it reaches validation after the client
key and KV checks. This uses one rate-limit slot and cannot create an issue.
Only then does it set the GitHub Actions secrets `HELM_FEEDBACK_CLIENT` and
`HELM_FEEDBACK_ENDPOINT` (the full HTTPS URL ending in `/v1/feedback`).

## Release and verification

The Windows and macOS **Release** jobs embed those settings at build time.
Existing installations need an update. Builds missing either value use
**Continue on GitHub**, where the reporter completes the prefilled form.
Keep the public visibility notice in the release.

- Run `npm test -- feedback`, `npm run test:worker` and
  `npm --prefix feedback-worker run typecheck` from the repository root.
- For a local bundle check, run `npm --prefix feedback-worker run deploy -- --dry-run`.
- Setup does not verify permission to create issues. When testing a new release
  on macOS and Windows, use only public-safe text for a live report. Check the
  issue link, labels and diagnostics. Offline, confirm that the draft remains
  editable and the GitHub fallback is available.

## Maintenance and data handling

Run `npm --prefix feedback-worker run deploy` for code updates. To renew the
GitHub token, run `cd feedback-worker` then `npx wrangler secret put GITHUB_TOKEN`.
Keep this token on the Worker. Never put it in the app or in a build variable.
Keep `CLIENT_KEY` stable across deployments so installed releases keep working.
The client key ships in Helm and only deters casual abuse.

The public issue includes the report text, app version, OS, architecture,
display count and two flags for installed Bibles and songs. The Worker adds
no contact information and does not redact free text. KV holds a per-IP
counter with a one-hour TTL for the five-requests-per-hour limit. KV does
not store message text. See [#183](https://github.com/chase-codes/helm/issues/183)
for the remaining privacy review.
