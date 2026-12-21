#!/usr/bin/env bash
# One-time setup. Run in a private terminal from the feedback-worker package.
set -euo pipefail
set +x
umask 077
repo=chase-codes/helm
existing=$(gh secret list --repo "$repo" --json name --jq '.[].name')
if grep -Eq '^HELM_FEEDBACK_(ENDPOINT|CLIENT)$' <<<"$existing"; then
  echo "Feedback release settings already exist. Check both settings before proceeding. Use npm run deploy for code updates." >&2
  exit 1
fi
if ! wrangler whoami --json >/dev/null; then
  wrangler login --use-keyring --scopes account:read user:read workers_scripts:write workers_kv:write
fi

echo "This deploys helm-feedback to Cloudflare and configures future releases of $repo."
echo "Use a fine-grained token for $repo only, with Issues read and write."
read -rs -p "Paste the GitHub token here (hidden), then press Return: " token
echo
if [[ ! "$token" =~ ^github_pat_[A-Za-z0-9_]+$ ]]; then
  echo "Expected a fine-grained GitHub token." >&2
  exit 1
fi
GH_TOKEN="$token" gh api "repos/$repo/issues?per_page=1" --silent

work=$(mktemp -d)
trap 'rm -f "$work/secrets.env" "$work/deploy.jsonl"; rmdir "$work"' EXIT
client=$(openssl rand -hex 24)
printf 'GITHUB_TOKEN=%s\nCLIENT_KEY=%s\n' "$token" "$client" > "$work/secrets.env"
unset token
WRANGLER_OUTPUT_FILE_PATH="$work/deploy.jsonl" wrangler deploy --secrets-file "$work/secrets.env"
rm -f "$work/secrets.env"

# A new workers.dev hostname can take several minutes to serve HTTPS.
# Wait for the route before sending the single invalid request that checks KV.
endpoint=$(CLIENT_KEY="$client" node --input-type=module - "$work/deploy.jsonl" <<'JS'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
const events = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
const deploy = events.find(e => e.type === 'deploy' && e.worker_name === 'helm-feedback')
const host = deploy?.targets.map(t => t.replace(/^https:\/\//, '')).find(t => /^helm-feedback\.[a-z0-9-]+\.workers\.dev$/.test(t))
if (!host) throw new Error('Could not identify the deployed helm-feedback.workers.dev URL.')
const url = `https://${host}/v1/feedback`
const deadline = Date.now() + 5 * 60_000
console.error('Waiting up to five minutes for the Worker to serve HTTPS…')
while (true) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => null)
  if (response?.status === 405 && (await response.json()).error === 'method not allowed') break
  if (Date.now() >= deadline) throw new Error('Worker HTTPS route is not ready. No release secrets were changed.')
  await delay(5000)
}
const check = await fetch(url, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
  headers: { 'Content-Type': 'application/json', 'X-Helm-Client': process.env.CLIENT_KEY },
  body: '{}',
})
if (check.status !== 400 || (await check.json()).error !== 'type must be bug|feature') {
  throw new Error(`Worker verification returned HTTP ${check.status}. No release secrets were changed.`)
}
console.log(url)
JS
)
printf %s "$client" | gh secret set HELM_FEEDBACK_CLIENT --repo "$repo"
printf %s "$endpoint" | gh secret set HELM_FEEDBACK_ENDPOINT --repo "$repo"
echo "Verified $endpoint and configured both release secrets. No issue was posted."
