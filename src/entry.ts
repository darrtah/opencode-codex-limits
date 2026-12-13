import { Plugin } from "@opencode/plugin"
import { Usage } from "./contract"
import { createQuotaCache, parseUsage } from "./quota-core.mjs"
import { validInterval } from "./preferences.mjs"
import { logFailure } from "./log-file.mjs"

type Meter = {
  id: string
  label: string
  usedPercent: number
  resetsAt?: number
  limited?: boolean
}

type ProviderUsage = {
  id: string
  name: string
  state: "ready" | "signed-out" | "unavailable"
  detail?: string
  stale?: boolean
  lastSuccess?: number
  permanent?: boolean
  accountLabel?: string
  meters: Meter[]
}

type Credential =
  | { type: "oauth"; access: string; expires: number; metadata?: Record<string, unknown> }
  | { type: "key"; key: string; metadata?: Record<string, unknown> }
  | { type: "external"; metadata?: Record<string, unknown> }

export default Plugin.define({
  id: "provider-usage",
  async setup(ctx) {
    const cache = createQuotaCache()
    let pending: Promise<unknown> | undefined
    let lastLogged = ""

    // A failing refresh used to be silent; keep one line in OpenCode's plugin log so the reason can be read later.
    const log = (level: "info" | "warn", message: string, extra?: Record<string, unknown>) => {
      const line = `${message}${extra ? ` ${JSON.stringify(extra)}` : ""}`
      if (line === lastLogged) return
      lastLogged = line
      try {
        const entry = { level, message: `provider-usage: ${line}` }
        const logger = (ctx.app as { log?: (value: typeof entry) => unknown } | undefined)?.log
        if (typeof logger === "function") void logger(entry)
        else console.log(entry.message)
      } catch {
        // Logging must never break the quota refresh.
      }
    }

    const refresh = async (accountID: string) => {
      let provider: ProviderUsage
      const started = Date.now()
      try {
        provider = await readChatGPT(ctx)
      } catch (cause) {
        provider = unavailable("openai", "Codex", `Не удалось прочитать подключение: ${String((cause as Error | undefined)?.message ?? cause)}`)
      }
      const current = await ctx.integration.connection.active("openai")
      if (current?.type !== "credential" || current.id !== accountID) {
        log("warn", "account changed while refreshing; reading discarded", { accountID, account: current?.id })
        return { checkedAt: Date.now(), providers: [unavailable("openai", "Codex", "Аккаунт изменился; обновите данные")] }
      }
      const updated = cache.update(accountID, provider)
      const shown = updated.providers[0]
      if (provider.state === "ready" && provider.meters.length) {
        log("info", "refreshed", { accountID, ms: Date.now() - started, meters: provider.meters.map((meter) => `${meter.label} ${meter.usedPercent}%`) })
      } else {
        const line = `refresh failed ${JSON.stringify({ accountID, ms: Date.now() - started, state: shown.state, detail: shown.detail, stale: shown.stale, lastSuccess: shown.lastSuccess })}`
        log("warn", line)
        logFailure(`provider-usage: ${line}`)
      }
      return updated
    }

    const runRefresh = (accountID: string) => {
      // Avoid simultaneous polls from several Desktop windows in this runtime.
      if (pending) return pending
      const work = refresh(accountID)
      pending = work
      return work.finally(() => {
        if (pending === work) pending = undefined
      })
    }

    const registration = await ctx.rpc.register(Usage, {
      snapshot: async (input) => {
        const fresh = Boolean((input as { fresh?: boolean } | undefined)?.fresh)
        const interval = validInterval((input as { interval?: number } | undefined)?.interval)
        const connection = await ctx.integration.connection.active("openai")
        const accountID = connection?.type === "credential" ? connection.id : undefined
        if (!accountID) return { checkedAt: Date.now(), providers: [signedOut("openai", "Codex")] }
        const label = await activeLabel(ctx, accountID)
        const hit = cache.get(accountID, fresh, Date.now(), interval)
        if (hit) return { ...hit, providers: hit.providers.map((provider) => ({ ...provider, accountLabel: label })) }
        const updated = await runRefresh(accountID)
        return { ...updated, providers: updated.providers.map((item) => ({ ...item, accountLabel: label })) }
      },
    })

    // The server reads the quotas on its own, so a failing request surfaces even when no window asks for data.
    log("info", "server refresh loop started")
    const timer = setInterval(() => {
      void (async () => {
        const connection = await ctx.integration.connection.active("openai")
        if (connection?.type !== "credential") return
        const cached = cache.account()
        if (cached && cached.id !== connection.id) {
          log("warn", "cached figures belong to another account", { current: connection.id, cached: cached.id })
        }
        await runRefresh(connection.id)
      })().catch(() => undefined)
    }, 5 * 60_000)
    ;(timer as { unref?: () => void }).unref?.()

    return () => {
      clearInterval(timer)
      registration.dispose()
    }
  },
})

async function readChatGPT(ctx: PluginContext): Promise<ProviderUsage> {
  const login = await chatLogin(ctx)
  if (!login) return signedOut("openai", "Codex")
  if (!login.accountID) return unavailable("openai", "Codex", login.reason)
  const body = await getJSON("https://chatgpt.com/backend-api/wham/usage", {
    authorization: `Bearer ${login.access}`,
    "ChatGPT-Account-Id": login.accountID,
  })
  if (!body.ok) return unavailable("openai", "Codex", body.error, body.permanent)
  const { meters, detail } = parseUsage(body.json)
  return ready("openai", "Codex", meters, detail)
}

async function chatLogin(ctx: PluginContext) {
  const credential = await active(ctx, "openai")
  const openAI =
    credential?.type === "oauth"
      ? {
          access: credential.access,
          accountID: stringOf(credential.metadata?.accountID) ?? stringOf(credential.metadata?.accountId) ?? accountFromToken(credential.access),
        }
      : undefined
  if (openAI?.accountID) return { access: openAI.access, accountID: openAI.accountID, reason: "" }
  if (openAI) return { access: openAI.access, reason: "В авторизации Codex отсутствует идентификатор аккаунта" }
  if (credential?.type === "key") {
    return { access: "", reason: "С API-ключом лимиты подписки недоступны" }
  }
  return
}

async function active(ctx: PluginContext, integrationID: string): Promise<Credential | undefined> {
  const connection = await ctx.integration.connection.active(integrationID)
  if (!connection) return
  return (await ctx.integration.connection.resolve(connection)) as Credential | undefined
}

async function activeLabel(ctx: PluginContext, credentialID: string) {
  try {
    const result = await ctx.integration.get({ integrationID: "openai" })
    return stringOf(result?.data?.connections?.find((item) => item.id === credentialID)?.label)
  } catch {
    return undefined
  }
}

function ready(id: string, name: string, meters: Meter[], detail?: string): ProviderUsage {
  return { id, name, state: "ready", meters, ...(detail ? { detail } : {}) }
}

function signedOut(id: string, name: string): ProviderUsage {
  return { id, name, state: "signed-out", meters: [] }
}

function unavailable(id: string, name: string, detail: string, permanent = false): ProviderUsage {
  return { id, name, state: "unavailable", detail, meters: [], ...(permanent ? { permanent } : {}) }
}

async function getJSON(url: string, headers: Record<string, string>) {
  let last = { ok: false as const, status: 0, permanent: false, error: "Не удалось получить данные" }
  // A cold connection or a slow upstream can time out once; one more try keeps the figures from freezing.
  for (let attempt = 0; attempt < 2; attempt++) {
    last = await once(url, headers)
    if (last.ok || last.permanent) break
  }
  return last
}

async function once(url: string, headers: Record<string, string>) {
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", ...headers },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    })
    if (response.ok) return { ok: true as const, status: response.status, json: (await response.json()) as unknown }
    const reason = await failureReason(response)
    return { ok: false as const, status: response.status, permanent: isPermanent(response.status), error: reason ? `HTTP ${response.status}: ${reason}` : `HTTP ${response.status}` }
  } catch (cause) {
    // A timeout or a network error may pass on the next attempt; a rejected certificate cannot fix itself.
    const detail = String((cause as Error | undefined)?.message ?? "")
    const key = /certificate|CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(detail) ? "Ошибка сертификата TLS" : ""
    return { ok: false as const, status: 0, permanent: false, error: key || "Не удалось получить данные" }
  }
}

// Cloudflare answers a blocked region with an HTML page instead of JSON; read only its short explanation.
async function failureReason(response: Response) {
  let text = ""
  try {
    // Read as text first: a Cloudflare block is HTML, and turning it into an error must not become another error.
    text = (await response.text()).slice(0, 4000)
  } catch {
    return undefined
  }
  const title = text.match(/<title>([^<]{1,120})<\/title>/i)?.[1]
  const ip = text.match(/\[IP:([0-9.]{7,15})/)?.[1]
  if (title) return ip ? `${title.trim()} (IP ${ip})` : title.trim()
  try {
    const parsed = JSON.parse(text) as { detail?: unknown; error?: { message?: unknown } }
    const message = typeof parsed.detail === "string" ? parsed.detail : typeof parsed.error?.message === "string" ? parsed.error.message : undefined
    return message?.slice(0, 160)
  } catch {
    return undefined
  }
}

function isPermanent(status: number) {
  // A rejected key, a blocked region or a rate limit will not clear in half a minute; a 5xx might.
  return status === 401 || status === 403 || status === 404 || status === 429
}

function stringOf(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function accountFromToken(token: string) {
  const part = token.split(".")[1]
  if (!part) return
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString()) as {
      chatgpt_account_id?: string
      organizations?: Array<{ id?: string }>
      "https://api.openai.com/auth"?: { chatgpt_account_id?: string; organizations?: Array<{ id?: string }> }
    }
    const auth = claims["https://api.openai.com/auth"]
    return (
      claims.chatgpt_account_id ??
      auth?.chatgpt_account_id ??
      claims.organizations?.[0]?.id ??
      auth?.organizations?.[0]?.id
    )
  } catch {
    return
  }
}
