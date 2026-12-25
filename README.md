# RelayDesk

Self-hosted customer support for websites and apps. RelayDesk answers questions from your FAQ, routes requests to a human when needed, and keeps the conversation in one place. Embed the customer widget on your site, give your team a separate operator dashboard, or build your own chat interface with the REST API.

**Start with no AI account.** Local FAQ matching works out of the box. You can add OpenAI, Claude, Gemini, Ollama, or an OpenAI-compatible endpoint later.

[Quick start](#quick-start) · [Try a conversation](#try-a-conversation) · [Knowledge base](#knowledge-base) · [AI setup](#ai-setup) · [Website widget](#website-widget) · [Operator dashboard](#operator-dashboard) · [REST API](#rest-api)

## Quick start

Choose one installation method. The dashboard and built-in widget labels are currently in Ukrainian. This guide uses English names and sidebar icons to help you navigate.

### Windows x64

1. Download [RelayDesk-5.exe](RelayDesk-5.exe) or run it from the repository. The executable includes the server and web interface.
2. Double-click the file. If the browser does not open, copy the private address from the console.
3. Keep the console open while using RelayDesk. Press **Ctrl+C** to stop the server.

The Windows build listens on the local computer. It stores data in `%LOCALAPPDATA%\RelayDesk`.

### Docker Compose

```sh
git clone https://github.com/yanteezy/relay-desk-ai-assistant.git
cd relay-desk-ai-assistant
docker compose up -d --build
docker compose logs relaydesk
```

Open the private dashboard URL printed in the logs. The default address is `http://localhost:3000`. Run `docker compose down` to stop the service. The named volume retains your data.

### Node.js

Install Node.js 24 or later. From the repository root, run the following commands.

```sh
npm ci
npm start
```

Open the URL printed in the terminal. By default, data is stored in `./data`.

> **Keep your admin link private.** The part after `#` contains your admin key. Never paste it into a widget, screenshot, or public issue. If you set `ADMIN_TOKEN` before startup, open the dashboard and enter that key manually.

## Try a conversation

This walkthrough tests both sides of a support request without calling a paid API.

1. Open **AI Agent** (robot icon), choose **Demo**, and enter `demo-relay-123`.
2. Select **Mriya-Chat** from the model list and save the configuration using the demo test button.
3. In the chat preview, start a new conversation and send **Hello**. The reply should include the model name.
4. Send **I need a human**. Keep the preview open.
5. In another tab, open **Operators** (headset icon) and launch the operator dashboard. Select the waiting conversation, take it over, and send a reply.
6. Return to the preview to see the reply. Close the conversation from the operator dashboard when finished.

The demo key works only with RelayDesk's local simulator. All three demo models use scripted greetings and local FAQ matching. Preview conversations appear in the real inbox, and saving a provider changes it for the entire workspace.

## Knowledge base

Open **Knowledge Base** (book icon). Replace the sample store policies with your own questions and answers, then save. The first two questions appear as suggestions in the widget.

For a quick English-language test, add the question **How can I track my order?** and an answer that reflects your actual order tracking process. Ask the same question in a new chat.

### Import from a database

| Source | What to provide |
| --- | --- |
| SQLite | A standalone database file up to 10 MB |
| PostgreSQL, MySQL, MariaDB | Host, port, database, username, and password |
| MongoDB | Direct server connection and database credentials |

1. Choose **Connect database**, select the engine, and name the source.
2. Select the SQLite file or enter the connection details. Use a read-only database account. Remote servers require TLS.
3. Test the connection. Select a table or collection, then map two text fields to **Question** and **Answer**.
4. Review the sample rows and add the import to your draft.
5. Remove private information and check the duplicate and invalid-row counts before saving.

Imports are manual snapshots. RelayDesk reads up to 100 rows and stores up to 100 FAQ entries in total. Questions can contain 200 characters and answers 2,000. Disconnecting a source leaves imported entries in place.

SQLite uploads retain a copy of the entire file. Use a dedicated export containing only approved support material. MongoDB discovery uses fields from the first document and does not support SRV or a separate authentication database in the wizard.

## AI setup

In **AI Agent**, customize the assistant's name and greeting. Choose a provider, enter the credentials, and wait for the model list to load. Select a chat model and use **Save and test** to verify it. If the provider does not expose a model catalog, choose manual entry and supply the exact model ID.

| Provider | Connection |
| --- | --- |
| Local FAQ | No key or model required |
| Demo | Local test key `demo-relay-123` |
| OpenAI, Anthropic Claude, Google Gemini | API key from the provider's developer platform |
| Ollama | A running Ollama server with a model installed. Default URL is `http://127.0.0.1:11434/v1` |
| OpenAI-compatible | Trusted API base URL including its version prefix, plus a key if required |

For Ollama running on the Docker host, use `http://host.docker.internal:11434/v1` and make sure the container can reach it.

The daily limit defaults to 100 model calls across the workspace and resets at midnight UTC. Tests and failed generation attempts count. When the limit is reached, RelayDesk falls back to local FAQ matching and hands unresolved questions to an operator. Set a separate spending limit with your provider where available.

A consumer chat subscription may not cover API usage. Check your provider's billing and data policies before enabling cloud responses. A generation request can include up to eight FAQ entries and eight recent messages.

## Website widget

Open **Integration** (plug icon), select the website option, choose a color, and copy the generated snippet. Paste it before the closing `</body>` tag.

```html
<script src="https://support.example.com/widget.js" defer></script>
```

Replace `support.example.com` with your public RelayDesk host. A localhost URL works only on the computer running the server. The widget uses Shadow DOM and saves the conversation ID and access token in the browser's local storage.

## Operator dashboard

Open **Operators** and launch the dashboard, or visit `/operator` on your RelayDesk host. Share the panel URL and the operator key separately with trusted teammates.

- Filter by waiting, human-managed, AI-managed, or closed conversations. Search the loaded message history to find a customer.
- Take over a conversation or send a reply directly. Automatic replies stop for that conversation.
- Select a quick reply to edit it before sending. Press **Enter** to send or **Shift+Enter** for a new line.
- Close the conversation when resolved. The customer can start a new one.

The panel refreshes every three seconds while visible and lists up to 200 conversations, prioritizing waiting requests. Operators share one key and one queue. Rotating the key revokes access for the whole team. Operators cannot change admin settings.

### Embed in an internal CRM

In **Operators**, allow the exact origin of your internal application, such as `https://crm.example.com`. Save it and copy the generated iframe into a staff-only page.

```html
<iframe
  src="https://support.example.com/operator"
  title="Support inbox"
  style="width:100%;height:85vh;border:0"
></iframe>
```

Operators sign in inside the panel. Keep the key out of the embed code. One external origin can be authorized at a time. For a native app, open the panel URL in a browser or a JavaScript-enabled WebView.

## REST API

Use the customer API to build a custom chat interface. The first message creates a conversation and returns its unique `id` and `token`. Keep that token scoped to the customer who started the conversation.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/config` | Read public widget settings |
| POST | `/api/v1/chat` | Start a conversation |
| GET | `/api/v1/chat/{id}` | Fetch messages and status |
| POST | `/api/v1/chat/{id}` | Send another message |

The two routes containing an ID require `Authorization: Bearer <conversation-token>`. Send messages as JSON, up to 2,000 characters each.

```js
const base = "https://support.example.com/api/v1/chat";

async function chat(session, message) {
  const response = await fetch(session ? base + "/" + session.id : base, {
    method: message ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session.token } : {})
    },
    body: message ? JSON.stringify({ message }) : undefined
  });
  if (!response.ok) throw new Error("Chat request failed: " + response.status);
  return { ...session, ...await response.json() };
}

let session = await chat(null, "How can I track my order?");
session = await chat(session, "I need a human");
session = await chat(session);
console.log(session.status, session.messages);
```

A conversation moves between `bot`, `waiting`, `human`, and `closed`. Poll the conversation while waiting for an operator response. Start a new one after closure.

## Deployment and backups

- The default Compose configuration binds to `127.0.0.1:3000`. Use a reverse proxy with HTTPS for access from other devices.
- The customer widget needs `/widget.js` and `/api/v1/*`. Restrict the admin dashboard and `/api/admin/*` to trusted users. If you publish the operator panel, also route its static assets and `/api/operator/*`.
- Configure request limits at the proxy. The built-in customer message limit is shared by connections that appear to come from the same IP address.
- Stop RelayDesk before copying the data directory. Preserve both `support.sqlite` and `connections.key`. Dashboard credentials and SQLite uploads are encrypted with that key. FAQ entries and chat history are stored as ordinary SQLite records. Protect the entire backup.
- Advanced installations can use [connections.example.json](connections.example.json) as a template. Keep actual credentials outside the public directory and version control. Setting `AI_MODEL` forces the compatible API configuration and locks model selection in the dashboard.

## Development

```sh
npm ci
npm test
```

To include the browser test on Windows with Microsoft Edge installed, run the following in PowerShell.

```powershell
$env:BROWSER_TEST = "msedge"
npm test
```

To build and smoke-test the standalone Windows executable, use Windows x64 with Node.js 26 and Edge.

```powershell
npm run build:windows
node windows-smoke.js
```

## License

RelayDesk is available under the [MIT License](LICENSE).
