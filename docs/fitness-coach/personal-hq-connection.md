# Connect the existing Personal HQ Project

CalebsGym remains the system of record. ChatGPT connects to the existing scoped MCP service over HTTPS. The phone syncs privately over Tailscale. ChatGPT normally has no route to a laptop’s localhost, LAN or private tailnet address. Laptop sleep, power loss or network failure makes live MCP unavailable. The phone can still record and plan. When service resumes, check the last sync timestamp before trusting a summary.

## Check access before setting up a relay

On ChatGPT web, in the workspace that owns Personal HQ, check **Settings → Apps → Advanced settings → Developer mode** and whether you can **Create** a custom MCP app. Some interfaces use **Plugins → Add custom MCP server**. Managed workspaces may require administrator enablement, app approval and publication to intended users. Existing OpenAI documentation describes full MCP write access for eligible Business, Enterprise and Edu workspaces and read-only developer access on some personal plans. The developer and Help Center documentation returned HTTP 403 from this Cloud environment during this pass. Current plan entitlements, availability of custom apps in this specific Project and eligible writes require verification on the owner’s account. [Developer mode and MCP apps](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) · [Connect to ChatGPT](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt) · [Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) · [OpenAI authenticated MCP example](https://github.com/openai/openai-apps-sdk-examples/tree/main/authenticated_server_python)

| Transport | Use and costs |
|---|---|
| Tailscale Serve | Private Android and browser access. Personal eligibility can keep it at $0. No ordinary ChatGPT route. |
| Stable HTTPS tunnel | Simplest future synthetic ChatGPT trial. Evaluate the assigned ngrok free development hostname, quotas, interstitials, and data handling first. A named Cloudflare Tunnel needs a Cloudflare account and a domain in Cloudflare DNS. The tunnel itself can cost $0, plus any domain renewal. Quick Tunnels use ephemeral hostnames unsuitable for a saved OAuth origin. |
| Host-managed HTTPS proxy | Can use free TLS and an existing hostname. Requires reachable ingress and router/firewall and certificate administration. |
| Private Drive | A private timestamped snapshot is the specified fallback if the custom app is unavailable. A write fallback also needs a separately implemented approved, idempotent command queue that returns canonical receipts. No live Drive bridge was deployed. |

[Tailscale Serve](https://tailscale.com/kb/1312/serve) · [ngrok free plan](https://ngrok.com/docs/pricing-limits/free-plan-limits) · [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)

Local use costs $0 incremental with existing hardware, qualifying accounts and storage. A test relay can also cost $0. Domain renewal or a qualifying ChatGPT subscription may add cost. No paid AI API is needed. If the existing plan cannot write, use read-only access if eligible or defer the connector.

## Later synthetic setup

1. Use a separate synthetic instance on its own port. Bootstrap its owner on localhost with password sign-in available, verify the password, and run `gym seal`. While stopped, set that instance’s `ORIGIN=https://<stable-host>`, `RP_ID=<stable-host>`, `MCP=on` and `COMPOSE_PROFILES=mcp` in `app.env`. Run `gym install` to build and start the MCP service. Keep the original private instance and passkeys. Passkeys bind to a hostname, so a later migration needs a tested recovery sign-in, a freshly enrolled passkey and a native sync check.
2. After approval for a synthetic public trial, point the stable HTTPS relay at the synthetic instance’s loopback web port. Keep internal API and MCP ports unbound. Use a deny-by-default relay policy that allows the MCP route, protected resource and authorization metadata, OAuth registration/authorization/token/revoke endpoints and the web login/consent pages and their necessary assets and API requests. Establish the precise browser route set in a synthetic rehearsal before allowing it. Reject unauthorized calls and avoid exposing pairing, administration, and unrelated profile API routes. Avoid logging payloads, authorization headers and receipts. Confirm the relay serves the MCP challenge and HTTPS discovery from outside the tailnet. A separate interactive access gate on MCP would also block ChatGPT unless its client can satisfy the gate. A relay can terminate TLS, putting it inside the privacy boundary. [Endpoint details](../MCP_REMOTE.md) · [OpenAI OAuth requirements](https://developers.openai.com/apps-sdk/build/auth)
3. In eligible ChatGPT web, enable Developer mode, choose **Settings → Apps → Create** or **Plugins → Add custom MCP server**, name it **CalebsGym test**, enter `https://<stable-host>/mcp`, select **OAuth**, and create it. Use automatic OAuth registration if the client fields are optional. Sign in to CalebsGym when prompted, enroll a passkey for the new origin and grant **Fitness and recovery → See** only. Confirm `fitness_summary` in ordinary chat before trying a normal chat inside **Personal HQ** through its composer app selector. If the custom app is absent, discovers no authenticated tools or requires incompatible OAuth registration, record the error and defer live Project access.
4. Reconnect with **Fitness and recovery → Change directly** only for a synthetic write test. Verify the record in CalebsGym, check the receipt and retry the same request ID. Test **Approved fitness goal changes** only if required, using the signed in-app owner review. Keep corrections and unrelated stock scopes off unless explicitly needed. Confirm stale and revoked calls fail. Verify dictation in text chat separately from live Voice and scheduled invocations. [Scope and owner review contract](personal-hq.md)

### Relay routes to verify

| Caller | Methods and paths |
|---|---|
| MCP client | `POST /mcp` and applicable transport methods on that same path |
| Metadata | `GET /.well-known/oauth-protected-resource/mcp`, `GET /.well-known/oauth-protected-resource`, `GET /.well-known/oauth-authorization-server`, `GET /.well-known/openid-configuration` |
| OAuth | `GET /api/oauth/authorize` and `POST /api/oauth/{register,token,revoke}` |
| Owner browser | The root app and its static assets, its sign-in requests and `GET /api/oauth/request` plus `POST /api/oauth/{approve,deny}`. Confirm these with the actual owner login method. If testing goal review over this origin, restrict access to `POST /api/personal-hq/review` to the owner and keep its signed-in session and proposal checks. |

OAuth grants revocable scoped access. Stored notes are data and carry no authority to issue instructions. Tool results can enter the ChatGPT conversation, subject to its workspace data settings. Keep raw backups and credentials out of ChatGPT and the relay.

## Disconnect

Revoke the connector from CalebsGym **Settings → Integrations → API tokens** or **Use your subscription**, then disconnect or delete the custom app in ChatGPT. Stop the public relay, remove its route and revoke its credentials. Set `MCP=off`, stop the enabled Compose profile with `gym stop` before removing `COMPOSE_PROFILES=mcp` from `app.env`, and run `gym install`. Confirm the relay is unreachable, `/mcp` is off at the origin, and private Android sync still works. Revoke credentials again after restoring a snapshot taken before revocation.

No public relay endpoint or ChatGPT connector was activated.
