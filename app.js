const appPage = document.body.dataset.page === "deck" ? "deck" : "board"
const byId = id => document.getElementById(id)
const escapeHTML = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;")
const copy = value => JSON.parse(JSON.stringify(value))
const uid = prefix => `${prefix}_${[...crypto.getRandomValues(new Uint32Array(4))].map(value => value.toString(16).padStart(8, "0")).join("")}`
const playerIds = ["p1", "p2"]
const nijiColors = ["R", "O", "Y", "G", "B", "I", "V"]
const textCardTypes = {other: "未設定", liver: "ライバーカード", event: "イベントカード", stage: "ステージカード", channel: "チャンネルカード"}
const textCardClasses = ["太陽", "月", "彗星", "星"]
function splitCardClasses(raw = "") {
    return [...new Set(raw.normalize("NFKC").split(/[,、・/|]/u).map(value => value.trim()).filter(Boolean))]
}
function cardClasses(item) {return splitCardClasses(item?.className)}
function cardClassInitials(classes) {return classes.map(value => Array.from(value)[0]).join("")}
const CARD_TAG_LIMITS = {text: 2000, count: 50, tag: 100}
function normalizeCardTags(raw) {
    const values = typeof raw === "string" ? raw.split(/[,，、]/u) : raw
    if (!Array.isArray(values) || values.some(value => typeof value !== "string") || values.join(",").length > CARD_TAG_LIMITS.text) throw new Error("タグはカンマ区切りで2000文字以内で入力してください。")
    const tags = [...new Set(values.map(value => value.replace(/[\s#＃]+/gu, "")).filter(Boolean))]
    if (tags.length > CARD_TAG_LIMITS.count || tags.some(tag => tag.length > CARD_TAG_LIMITS.tag)) throw new Error("タグは50個まで、各100文字以内で入力してください。")
    return tags
}
function validCardTags(tags) {
    if (!Array.isArray(tags)) return false
    try {return JSON.stringify(tags) === JSON.stringify(normalizeCardTags(tags))} catch {return false}
}
function cardTypeSupportsTags(type) {return ["liver", "event", "stage", "channel"].includes(type)}
function cardTags(item) {return item && cardTypeSupportsTags(textCardType(item)) && Array.isArray(item.tags) ? item.tags : []}
function cardTagsHTML(item, className = "card-detail-tags") {
    const tags = cardTags(item)
    return tags.length ? `<div class="${escapeHTML(className)}">${tags.map(tag => `<span>#${escapeHTML(tag)}</span>`).join("")}</div>` : ""
}
const CARD_RESTRICTION_LIMITS = {text: 2000, count: 50, value: 200}
function normalizeCardRestriction(raw) {
    if (typeof raw !== "string" || raw.length > CARD_RESTRICTION_LIMITS.text) throw new Error("限定はカンマ区切りで2000文字以内で入力してください。")
    const values = [...new Set(raw.split(/[,，、]/u).map(value => value.replace(/[\s#＃]+/gu, "")).filter(Boolean))]
    if (values.length > CARD_RESTRICTION_LIMITS.count || values.some(value => value.length > CARD_RESTRICTION_LIMITS.value)) throw new Error("限定は50個まで、各200文字以内で入力してください。")
    return values.join(",")
}
function validCardRestriction(raw) {
    try {return typeof raw === "string" && raw === normalizeCardRestriction(raw)} catch {return false}
}
function cardRestrictionHTML(item, className = "card-detail-restriction") {
    if (!item?.restriction) return ""
    const labels = item.restriction.split(",").map(value => value === "同じ" ? "同じ#" : value)
    return `<p class="${escapeHTML(className)}">限定：${labels.map(escapeHTML).join(" / ")}</p>`
}
function deckCardAllowedByChannel(item, channel) {
    if (!item || !channel || textCardType(channel) !== "channel") return false
    const channelClasses = cardClasses(channel)
    if (!cardClasses(item).some(value => channelClasses.includes(value))) return false
    if (!item.restriction) return true
    const channelTags = new Set(cardTags(channel)), channelName = channel.name.replace(/\s+/gu, "")
    return item.restriction.split(",").some(value => value === "同じ"
        ? cardTags(item).some(tag => channelTags.has(tag))
        : channelTags.has(value) || channelName === value)
}
// BUNDLED_CARD_DATA_START
const BUNDLED_CARD_CSV_LIMITS = {fileBytes: 1024 * 1024, cards: 500, timeout: 10000}
const BUNDLED_CARD_CSV_HEADERS = ["ID", "カード名", "種別", "クラス", "レベル", "パワー", "色", "タグ", "限定", "アイリスワン", "効果"]
let bundledDefinitionsCache = null
let bundledCardLoadError = null
let bundledDefinitionsLoading = null
const BUNDLED_CARD_CSV_TYPES = {LIVER: "liver", ライバー: "liver", ライバーカード: "liver", EVENT: "event", イベント: "event", イベントカード: "event", STAGE: "stage", ステージ: "stage", ステージカード: "stage", CHANNEL: "channel", チャンネル: "channel", チャンネルカード: "channel"}
const BUNDLED_CARD_CSV_CLASSES = {SOL: "太陽", LUNA: "月", COMET: "彗星", STELLA: "星", 太陽: "太陽", 月: "月", 彗星: "彗星", 星: "星"}
const BUNDLED_CARD_CSV_COLORS = {R: "R", O: "O", Y: "Y", G: "G", B: "B", I: "I", V: "V", 赤: "R", 橙: "O", 黄: "Y", 緑: "G", 青: "B", 藍: "I", 紫: "V"}
function normalizeBundledCardCsvRows(rows) {
    if (!rows.length) throw new Error("default-cards.csvにカード情報がありません。")
    const headers = rows[0].values.map(field => field.normalize("NFKC").trim())
    const hasIrisOne = headers.includes("アイリスワン")
    const expected = hasIrisOne ? BUNDLED_CARD_CSV_HEADERS : BUNDLED_CARD_CSV_HEADERS.filter(header => header !== "アイリスワン")
    if (headers.length !== expected.length || new Set(headers).size !== headers.length || expected.some(header => !headers.includes(header))) {
        throw new Error(`default-cards.csv ${rows[0].rowNumber}行目：見出しは${BUNDLED_CARD_CSV_HEADERS.join("・")}にしてください。`)
    }
    const columns = new Map(headers.map((header, index) => [header, index]))
    const keys = new Set(), cards = []
    for (const row of rows.slice(1)) {
        const fail = message => {throw new Error("default-cards.csv " + row.rowNumber + "行目：" + message)}
        if (row.values.length !== headers.length) fail(`列数が見出しの${headers.length}項目と一致しません。カンマや改行を含む値は引用符で囲んでください。`)
        const value = label => row.values[columns.get(label)]
        const readText = (label, maximum, required = false) => {
            const raw = value(label)
            if (raw.length > maximum) fail(label + "は" + maximum + "文字以内にしてください。")
            const result = raw.trim()
            if (required && !result) fail(label + "が空欄です。")
            return result
        }
        const key = readText("ID", 100, true)
        if (!/^[A-Za-z0-9_-]+$/.test(key) || ["__proto__", "prototype", "constructor"].includes(key)) fail("IDには半角英数字・ハイフン・アンダーバーを使い、予約語は避けてください。")
        if (keys.has(key)) fail("ID「" + key + "」が重複しています。")
        const name = readText("カード名", 200, true), rawType = readText("種別", 40, true).toUpperCase()
        if (!Object.hasOwn(BUNDLED_CARD_CSV_TYPES, rawType)) fail("種別「" + rawType + "」に対応していません。")
        const classes = splitCardClasses(readText("クラス", 40).toUpperCase()).map(value => {
            if (!Object.hasOwn(BUNDLED_CARD_CSV_CLASSES, value)) fail("クラス「" + value + "」に対応していません。")
            return BUNDLED_CARD_CSV_CLASSES[value]
        })
        const cardType = BUNDLED_CARD_CSV_TYPES[rawType]
        const number = (label, maximum) => {
            const raw = value(label).trim()
            if (raw === "") return null
            const result = Number(raw)
            if (!/^\d+(?:\.0+)?$/.test(raw) || !Number.isSafeInteger(result) || result > maximum) fail(label + "は0～" + maximum + "の整数にしてください。")
            return result
        }
        const cost = number("レベル", 999), power = number("パワー", 999999), text = value("効果")
        if (text.length > 10000) fail("効果は10000文字以内にしてください。")
        let colors = []
        if (cardType === "liver") {
            const rawColors = value("色")
            if (rawColors.length > 200) fail("色は200文字以内にしてください。")
            const selected = new Set()
            for (const token of rawColors.normalize("NFKC").toUpperCase().replace(/[\s,、・/|]+/g, "")) {
                if (!Object.hasOwn(BUNDLED_CARD_CSV_COLORS, token)) fail("色欄の「" + token + "」に対応していません。")
                selected.add(BUNDLED_CARD_CSV_COLORS[token])
            }
            colors = nijiColors.filter(color => selected.has(color))
        }
        let tags, restriction
        try {tags = normalizeCardTags(value("タグ")); restriction = normalizeCardRestriction(value("限定"))}
        catch (error) {fail(error.message)}
        const irisOne = hasIrisOne ? value("アイリスワン").trim() : "F"
        if (irisOne !== "T" && irisOne !== "F") fail("アイリスワンはTまたはFで指定してください。")
        keys.add(key)
        cards.push({key, name, text, cardType, className: [...new Set(classes)].join(","),
            cost: cardType === "channel" ? null : cost, power: cardType === "liver" ? power : null,
            colors, tags, restriction, irisOne: irisOne === "T", sourceRow: row.rowNumber})
    }
    if (!cards.length) throw new Error("default-cards.csvに読み込めるカードがありません。")
    return {source: "default-cards.csv", sourceSheet: "CSV", cards}
}
function parseBundledCardCsv(source) {
    if (typeof source !== "string") throw new Error("CSVの内容を読み取れませんでした。")
    if (source.length > BUNDLED_CARD_CSV_LIMITS.fileBytes || new TextEncoder().encode(source).byteLength > BUNDLED_CARD_CSV_LIMITS.fileBytes) throw new Error("default-cards.csvは1MB以下にしてください。")
    const text = source.replace(/^\uFEFF/u, ""), rows = []
    let values = [], value = "", quoted = false, closedQuote = false, line = 1, rowLine = 1
    const fail = message => {throw new Error("default-cards.csv " + line + "行目：" + message)}
    const finishField = () => {
        values.push(value); value = ""; closedQuote = false
        if (values.length > BUNDLED_CARD_CSV_HEADERS.length) fail("列数が11項目を超えています。カンマや改行を含む値は引用符で囲んでください。")
    }
    const finishRow = () => {
        finishField()
        if (values.some(field => field.trim())) rows.push({rowNumber: rowLine, values})
        values = []
        if (rows.length > BUNDLED_CARD_CSV_LIMITS.cards + 1) fail("カードは500種類までです。")
    }
    for (let index = 0; index < text.length; index++) {
        const character = text[index]
        if (quoted) {
            if (character === '"') {
                if (text[index + 1] === '"') {value += '"'; index++}
                else {quoted = false; closedQuote = true}
            } else {
                value += character
                if (character === "\r") {
                    if (text[index + 1] === "\n") {value += "\n"; index++}
                    line++
                } else if (character === "\n") line++
            }
            continue
        }
        if (character === ",") {finishField(); continue}
        if (character === "\r" || character === "\n") {
            finishRow()
            if (character === "\r" && text[index + 1] === "\n") index++
            line++; rowLine = line
            continue
        }
        if (closedQuote) fail("引用符を閉じた後は、カンマか改行を置いてください。")
        if (character === '"') {
            if (value) fail("値の途中にある引用符は、値全体を引用符で囲み、二重の引用符にしてください。")
            quoted = true
        } else value += character
    }
    if (quoted) fail("引用符が閉じていません。")
    if (value || values.length || closedQuote) finishRow()
    if (!rows.length) throw new Error("default-cards.csvにカード情報がありません。")
    return normalizeBundledCardCsvRows(rows)
}
function bundledCardDefinitions() {
    if (bundledDefinitionsCache === null) throw new Error("標準カードをまだ読み込めていません。default-cards.csvを本体と同じフォルダに配置して、画面を開き直してください。")
    return copy(bundledDefinitionsCache)
}
function renderBundledCardLoadNotice(error) {
    byId("bundledCardLoadNotice")?.remove()
    if (!error) return
    const panel = document.createElement("section")
    panel.id = "bundledCardLoadNotice"
    panel.className = "dm-local-transfer-notice"
    panel.setAttribute("role", "status")
    const message = document.createElement("p")
    message.textContent = error.message || String(error)
    panel.appendChild(message)
    const anchor = document.querySelector(".layout") || byId("deckPage") || byId("modal")
    document.body.insertBefore(panel, anchor)
}
async function loadBundledCardDefinitions() {
    if (bundledDefinitionsCache !== null) return true
    if (bundledDefinitionsLoading) return bundledDefinitionsLoading
    bundledDefinitionsLoading = (async () => {
        let timeout = null
        try {
            if (!["http:", "https:"].includes(location.protocol)) throw new Error("標準カードを自動で読み込むには、フォルダ内のlaunch.batから起動してください。HTMLファイルを直接開く方式ではCSVを読み込めません。以前の保存データはこの画面からJSON保存できます。")
            const url = new URL("default-cards.csv", appRootURL())
            if (url.origin !== location.origin) throw new Error("標準カードの読み込み先がサイトと一致しません。")
            const controller = new AbortController()
            timeout = setTimeout(() => controller.abort(), BUNDLED_CARD_CSV_LIMITS.timeout)
            let response
            try {response = await fetch(url.href, {cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal})}
            catch (error) {
                if (error.name === "AbortError") throw error
                throw new Error("default-cards.csvを取得できませんでした。接続とCSVの配置を確認して、画面を開き直してください。")
            }
            if (!response.ok) throw new Error("default-cards.csvを取得できませんでした（HTTP " + response.status + "）。本体と同じフォルダに配置してください。")
            const contentLength = Number(response.headers.get("content-length"))
            if (Number.isFinite(contentLength) && contentLength > BUNDLED_CARD_CSV_LIMITS.fileBytes) {controller.abort(); throw new Error("default-cards.csvは1MB以下にしてください。")}
            if (!response.body?.getReader) throw new Error("このブラウザはCSVの読み込みに対応していません。PCのChromeまたはFirefoxで開いてください。")
            const reader = response.body.getReader(), chunks = []
            let length = 0
            try {
                while (true) {
                    const chunk = await reader.read()
                    if (chunk.done) break
                    length += chunk.value.byteLength
                    if (length > BUNDLED_CARD_CSV_LIMITS.fileBytes) {
                        controller.abort()
                        await reader.cancel().catch(() => {})
                        throw new Error("default-cards.csvは1MB以下にしてください。")
                    }
                    chunks.push(chunk.value)
                }
            } finally {reader.releaseLock()}
            const bytes = new Uint8Array(length)
            let offset = 0
            for (const chunk of chunks) {bytes.set(chunk, offset); offset += chunk.byteLength}
            let text
            try {text = new TextDecoder("utf-8", {fatal: true}).decode(bytes)}
            catch {throw new Error("default-cards.csvをUTF-8形式で保存してください。")}
            const library = parseBundledCardCsv(text)
            bundledDefinitionsCache = library.cards.map(card => ({
                sourceCardKey: card.key, name: card.name, text: card.text, asset: "",
                cardType: card.cardType, className: card.className, cost: card.cost,
                power: card.power, colors: [...card.colors], tags: [...card.tags], restriction: card.restriction, irisOne: card.irisOne
            }))
            bundledCardLoadError = null
            renderBundledCardLoadNotice(null)
            return true
        } catch (error) {
            bundledCardLoadError = error.name === "AbortError" ? new Error("default-cards.csvの読み込みが10秒以内に完了しませんでした。接続を確認して画面を開き直してください。") : error
            console.error("Default card CSV loading failed", bundledCardLoadError)
            renderBundledCardLoadNotice(new Error("標準カードを読み込めませんでした。" + bundledCardLoadError.message))
            return false
        } finally {
            if (timeout !== null) clearTimeout(timeout)
        }
    })()
    const pending = bundledDefinitionsLoading
    try {return await pending}
    finally {if (bundledDefinitionsLoading === pending) bundledDefinitionsLoading = null}
}
function syncBundledCards(catalog, definitions) {
    const bundled = new Map(definitions.map(item => [item.sourceCardKey, item]))
    const updated = []
    for (const [id, item] of Object.entries(catalog)) {
        const standard = bundled.get(item.sourceCardKey)
        if (isColorDefinition(item) || !standard) continue
        // Refresh CSV metadata while keeping the definition ID and attached image.
        const next = {...item, ...copy(standard), asset: item.asset}
        if (JSON.stringify(item) === JSON.stringify(next)) continue
        catalog[id] = next
        updated.push({id, item: next})
    }
    return updated
}
function addBundledCardsToState(candidate) {
    const definitions = bundledCardDefinitions()
    const registered = new Set(Object.values(candidate.catalog).map(item => item.sourceCardKey).filter(Boolean))
    const missing = definitions.filter(item => !registered.has(item.sourceCardKey))
    const updated = syncBundledCards(candidate.catalog, definitions)
    if (Object.values(candidate.catalog).filter(item => !isColorDefinition(item)).length + missing.length > 500) return {added: 0, updated: updated.length, limitReached: true}
    for (const item of missing) {
        const base = `builtin_${item.sourceCardKey.replaceAll("-", "_")}`
        let id = base.slice(0, 90), index = 2
        while (Object.hasOwn(candidate.catalog, id)) {const suffix = `_${index++}`; id = `${base.slice(0, 90 - suffix.length)}${suffix}`}
        candidate.catalog[id] = item
    }
    return {added: missing.length, updated: updated.length, limitReached: false}
}
function libraryCardSummary(item) {
    const parts = [item.sourceCardKey, textCardTypes[textCardType(item)], cardClasses(item).join("・")]
    if (textCardType(item) !== "channel" && item.cost !== undefined && item.cost !== null) parts.push(`レベル ${item.cost}`)
    if (textCardType(item) === "liver" && item.power !== undefined && item.power !== null) parts.push(`パワー ${item.power}`)
    return parts.filter(Boolean).join(" / ")
}
// BUNDLED_CARD_DATA_END
const colorNames = {R: "赤", O: "橙", Y: "黄", G: "緑", B: "青", I: "藍", V: "紫"}
const phases = ["スタート", "メイン", "アクション", "セット", "エンド"]
const FIELD_CARD_LIMIT = 5
const underCardParents = {channel_under: "channel", stage_under: "stage"}
const defaultZones = () => [
    {id: "deck", label: "山札", mode: "pile", hidden: true},
    {id: "field", label: "フィールド", mode: "row", hidden: false},
    {id: "set", label: "セット", mode: "pile", hidden: true},
    {id: "channel", label: "チャンネル", mode: "row", hidden: false},
    {id: "channel_under", label: "チャンネルの下", mode: "row", hidden: false},
    {id: "stage", label: "ステージ", mode: "row", hidden: false},
    {id: "stage_under", label: "ステージの下", mode: "row", hidden: false},
    {id: "discard", label: "ログ", mode: "pile", hidden: false},
    {id: "colorline", label: "カラーライン", mode: "row", hidden: true},
    ...nijiColors.map(color => ({id: `niji_${color.toLowerCase()}`, label: `にじ ${color}`, mode: "row", hidden: false})),
    {id: "hand", label: "手札", mode: "hand", hidden: false}
]
// Upgrade earlier saves to the current playmat and single-card slots.
function upgradeLayout(candidate) {
    initializeUnderCardZones(candidate)
    if (candidate.layoutVersion !== 2) {
        for (const zone of defaultZones()) {
            if (candidate.zones.some(existing => existing.id === zone.id)) continue
            candidate.zones.push(zone)
            for (const player of playerIds) candidate.locations[player][zone.id] = []
        }
        const discard = candidate.zones.find(zone => zone.id === "discard")
        if (["捨札（仮）", "捨札"].includes(discard.label)) discard.label = "ログ"
        candidate.phase = 0
        candidate.layoutVersion = 2
    }
    const restoreCard = (id, player) => {
        const card = candidate.cards[id]
        const color = isColorDefinition(candidate.catalog[card.definition])
        candidate.locations[color ? card.colorOwner : player][color ? "colorline" : "discard"].unshift(id)
        card.faceDown = color
        card.rotated = false
    }
    if (candidate.rulesVersion !== 1) {
        const standardIds = new Set(defaultZones().map(zone => zone.id))
        for (const zone of candidate.zones.filter(zone => !standardIds.has(zone.id))) {
            for (const player of playerIds) {
                for (const id of candidate.locations[player][zone.id]) restoreCard(id, player)
                delete candidate.locations[player][zone.id]
            }
        }
        candidate.zones = candidate.zones.filter(zone => standardIds.has(zone.id))
    }
    if (candidate.colorSetupVersion !== 1) {
        for (const player of playerIds) {
            const previousCards = candidate.locations[player].colorline.filter(id => !isColorDefinition(candidate.catalog[candidate.cards[id].definition]))
            candidate.locations[player].colorline = candidate.locations[player].colorline.filter(id => isColorDefinition(candidate.catalog[candidate.cards[id].definition]))
            for (const id of previousCards) restoreCard(id, player)
        }
    }
    initializeColorCards(candidate)
    if (candidate.rulesVersion !== 1) {
        for (const player of playerIds) {
            for (const zone of ["set", "stage", "channel"]) {
                const ids = candidate.locations[player][zone]
                const regularIds = ids.filter(id => !isColorDefinition(candidate.catalog[candidate.cards[id].definition]))
                const retained = regularIds.at(-1)
                candidate.locations[player][zone] = retained ? [retained] : []
                for (const id of ids) if (id !== retained) restoreCard(id, player)
            }
        }
        candidate.rulesVersion = 1
    }
    initializeChannelConfiguration(candidate)
    for (const player of playerIds) for (const id of candidate.locations[player].hand) candidate.cards[id].rotated = false
    return candidate
}
function initializeUnderCardZones(candidate) {
    for (const zone of defaultZones().filter(zone => Object.hasOwn(underCardParents, zone.id))) {
        if (!candidate.zones.some(existing => existing.id === zone.id)) {
            candidate.zones.push({...zone})
            for (const player of playerIds) candidate.locations[player][zone.id] = []
        }
    }
    return candidate
}
function requireUnderCards(ids, player, destination) {
    const parent = underCardParents[destination], label = zoneById(parent).label
    if (!state.locations[player][parent].length) throw new Error(`先に${label}を${parent === "channel" ? "設定" : "配置"}してください。`)
    if (ids.includes(state.locations[player][parent][0])) throw new Error("本体のカードをその下に移動することはできません。")
    if (ids.some(id => colorForCard(id) || textCardType(definition(id)) === "channel")) throw new Error(`${label}の下には通常カードを置いてください。`)
}
function discardUnderCardsRaw(player, parent) {
    const under = state.locations[player][`${parent}_under`]
    if (!under?.length) return
    const ids = under.splice(0)
    state.locations[player].discard.unshift(...ids.slice().reverse())
    for (const id of ids) {
        state.cards[id].faceDown = false
        state.cards[id].rotated = false
    }
}
function isColorDefinition(item) {return item?.kind === "color"}
function initializeChannelConfiguration(candidate) {
    if (!candidate.channelDefinitions) candidate.channelDefinitions = Object.fromEntries(playerIds.map(player => [player, candidate.cards[candidate.locations[player].channel[0]]?.definition || ""]))
    for (const player of playerIds) candidate.decklists[player] = candidate.decklists[player].filter(item => item.definition !== candidate.channelDefinitions[player])
    return candidate
}
function colorForCard(id) {
    const card = state.cards[id]
    const item = card && state.catalog[card.definition]
    return isColorDefinition(item) ? item.color : null
}
function initializeColorCards(candidate) {
    for (const color of nijiColors) {
        let definitionId = Object.keys(candidate.catalog).find(id => isColorDefinition(candidate.catalog[id]) && candidate.catalog[id].color === color)
        if (!definitionId) {
            definitionId = uid("color_definition")
            candidate.catalog[definitionId] = {name: `${colorNames[color]}のカラーカード`, text: "カラーラインでは裏向きで開始します。表裏の変更とにじエリアへの移動を手動で操作できます。", asset: "", kind: "color", color}
        }
        for (const player of playerIds) {
            const exists = Object.values(candidate.cards).some(card => card.colorOwner === player && isColorDefinition(candidate.catalog[card.definition]) && candidate.catalog[card.definition].color === color)
            if (exists) continue
            const id = uid("color_card")
            candidate.cards[id] = {definition: definitionId, colorOwner: player, faceDown: true, rotated: false, counter: 0, note: ""}
            candidate.locations[player].colorline.push(id)
        }
    }
    candidate.colorSetupVersion = 1
    return candidate
}
function resetColorCards(player) {
    if (!playerIds.includes(player)) throw new Error("Invalid color card owner.")
    initializeColorCards(state)
    const ids = nijiColors.map(color => Object.keys(state.cards).find(id => state.cards[id].colorOwner === player && colorForCard(id) === color))
    moveRaw(ids, player, "colorline", "first")
    for (const id of ids) Object.assign(state.cards[id], {faceDown: true, rotated: false, counter: 0, note: ""})
}
function blankState() {
    const zones = defaultZones()
    const players = {}
    const locations = {}
    const decklists = {}
    for (const [index, player] of playerIds.entries()) {
        players[player] = {name: `プレイヤー ${index + 1}`, meters: [{label: "カウンター A", value: 0}, {label: "カウンター B", value: 0}]}
        locations[player] = Object.fromEntries(zones.map(zone => [zone.id, []]))
        decklists[player] = []
    }
    return initializeColorCards({version: 1, layoutVersion: 2, rulesVersion: 1, channelDefinitions: {p1: "", p2: ""}, phase: 0, showOpponent: false, active: "p1", turn: 1, zones, players, locations, cards: {}, catalog: {}, decklists, log: []})
}
let state = blankState()
let assets = {}
let undoStack = []
let redoStack = []
let database = null
let saveTimer = null
let saveVersion = 0
let toastTimer = null
let modalKind = ""
let inspectContext = null
let previewCardId = null
let previewReturnContext = null
let editorPlayer = "p1"
const ui = {selection: new Set(), tab: "operation", drawCount: 1, peekCount: 3, playerDeckCounts: {p1: {drawCount: 1, peekCount: 3}, p2: {drawCount: 1, peekCount: 3}}, discardCount: 1, initialCount: 5, bothHands: false, movePlayer: "p1", moveZone: "field", deckMoveZone: "field", pileMoveSide: "self", pileMoveZone: "field", position: "last", dragging: false, touched: false}
let renderedSelectionCount = 0
// REPLAY_START
const REPLAY_MAX_OPERATIONS = 1000
const REPLAY_MAX_BYTES = 100000000
const replay = {data: null, recording: false, mode: "manual", playing: false, index: 0, stepSeconds: 1, timer: null, manual: null, epoch: 0, dismissedCutInIndex: -1, cutInKey: "", cutInEditor: null}

function replayInspectionView() {
    if (!byId("modal").open) return null
    if (modalKind === "zone" && inspectContext?.zone === "deck") {
        const {player, limit} = inspectContext
        return {player, kind: limit === null ? "all" : "top", cards: [...inspectorIds()]}
    }
    if (modalKind === "preview" && previewCardId) {
        const location = where(previewCardId)
        if (location?.zone === "deck") return {player: location.player, kind: "card", cards: [previewCardId]}
    }
    return null
}

function replayFrame(label, delay) {
    const snapshot = copy(state)
    snapshot.log = []
    return {label, delay, state: snapshot, view: {bothHands: ui.bothHands, inspection: replayInspectionView()}}
}
function collectReplayAssets(target) {
    for (const item of Object.values(state.catalog)) if (item.asset) target[item.asset] = assets[item.asset]
}
function validateReplayRecord(record) {
    const object = value => value !== null && typeof value === "object" && !Array.isArray(value)
    if (!object(record) || record.format !== "nijinana-replay" || record.formatVersion !== 1) throw new Error("対応していないリプレイ形式です。")
    if (typeof record.createdAt !== "string" || record.createdAt.length > 40 || !Number.isFinite(Date.parse(record.createdAt))) throw new Error("リプレイの日時が不正です。")
    if (!Array.isArray(record.frames) || !record.frames.length || record.frames.length > REPLAY_MAX_OPERATIONS + 1) throw new Error("リプレイの操作数が不正です。")
    if (new Blob([JSON.stringify(record)]).size > REPLAY_MAX_BYTES) throw new Error("リプレイは100MBまでです。")
    for (const [index, frame] of record.frames.entries()) {
        if (!object(frame) || typeof frame.label !== "string" || frame.label.length > 300 || !Number.isInteger(frame.delay) || frame.delay < 0 || frame.delay > 60000 || (index === 0 && frame.delay !== 0)) throw new Error("リプレイの操作が不正です。")
        if (!object(frame.view) || typeof frame.view.bothHands !== "boolean") throw new Error("リプレイの表示設定が不正です。")
        const cutIn = frame.view.cutIn
        if (cutIn !== undefined && cutIn !== null && (!object(cutIn) || index === 0 || typeof cutIn.text !== "string" || !cutIn.text.length || cutIn.text.length > 300 || cutIn.text !== cutIn.text.trim())) throw new Error("リプレイのカットインが不正です。")
        if (frame.state?.layoutVersion !== 2 || frame.state?.rulesVersion !== 1 || frame.state?.colorSetupVersion !== 1 || !frame.state?.channelDefinitions) throw new Error("対応していない盤面形式です。")
        checkState(frame.state, record.assets, index === 0)
        const inspection = frame.view.inspection
        if (inspection !== undefined && inspection !== null) {
            if (!object(inspection) || !playerIds.includes(inspection.player) || !["top", "all", "card"].includes(inspection.kind) || !Array.isArray(inspection.cards)) throw new Error("リプレイの確認カードが不正です。")
            const deck = frame.state.locations[inspection.player].deck
            if (inspection.cards.length > deck.length || (inspection.kind === "card" && inspection.cards.length !== 1) || new Set(inspection.cards).size !== inspection.cards.length || inspection.cards.some(id => typeof id !== "string" || !Object.hasOwn(frame.state.cards, id) || !deck.includes(id))) throw new Error("リプレイの確認カードが不正です。")
        }
    }
    return true
}
function startReplayRecording() {
    if (replay.mode !== "manual" || replay.recording) return false
    try {
        closeModal(false)
        const data = {format: "nijinana-replay", formatVersion: 1, createdAt: new Date().toISOString(), assets: {}, frames: [replayFrame("開始時の盤面", 0)]}
        collectReplayAssets(data.assets)
        validateRecord(buildRecord(data))
        replay.data = data
        replay.recording = true
        replay.index = 0
        replay.epoch += 1
        ui.touched = true
        renderReplayControls()
        scheduleSave()
        notify("記録を開始しました。盤面を操作したら「記録終了」を押してください。")
        return true
    } catch (error) {notify(`記録を開始できませんでした。${error.message}`, true); return false}
}
function captureReplayFrame(label, cutIn = null) {
    if (!replay.recording || replay.mode !== "manual") return false
    try {
        const frame = replayFrame(label, 1500)
        if (cutIn) frame.view.cutIn = copy(cutIn)
        const previous = replay.data.frames.at(-1)
        const comparable = entry => [entry.state, {bothHands: entry.view.bothHands, inspection: entry.view.inspection || null}]
        if (!cutIn && JSON.stringify(comparable(frame)) === JSON.stringify(comparable(previous))) return false
        const sharedAssets = {...replay.data.assets}
        collectReplayAssets(sharedAssets)
        const next = {...replay.data, assets: sharedAssets, frames: [...replay.data.frames, frame]}
        if (new Blob([JSON.stringify(buildRecord(next))]).size > REPLAY_MAX_BYTES) {
            stopReplayRecording()
            notify("容量の上限に達したため記録を終了しました。直前の操作は記録に含みません。", true)
            return false
        }
        replay.data = next
        if (next.frames.length >= REPLAY_MAX_OPERATIONS + 1) {
            stopReplayRecording()
            notify(`${REPLAY_MAX_OPERATIONS}操作を記録したため、記録を終了しました。`)
        }
        renderReplayControls()
        scheduleSave()
        return true
    } catch (error) {
        stopReplayRecording()
        notify(`記録を終了しました。${error.message}`, true)
        return false
    }
}
function stopReplayRecording() {
    if (!replay.recording) return false
    replay.recording = false
    replay.epoch += 1
    renderReplayControls()
    scheduleSave()
    return true
}
function pauseReplay() {
    clearTimeout(replay.timer)
    replay.timer = null
    replay.playing = false
    renderReplayControls()
}
function showReplayFrame(index) {
    replay.index = Math.max(0, Math.min(replay.data.frames.length - 1, Math.trunc(Number(index)) || 0))
    replay.dismissedCutInIndex = -1
    const frame = replay.data.frames[replay.index]
    state = initializeUnderCardZones(copy(frame.state))
    assets = replay.data.assets
    ui.bothHands = frame.view.bothHands
    ui.selection.clear()
    ui.movePlayer = state.active
    render()
}
function enterReplay() {
    if (!replay.data || replay.recording || replay.mode !== "manual") return false
    clearTimeout(saveTimer)
    replay.manual = {state, assets, undoStack, redoStack, editorPlayer, ui: {...ui, selection: new Set(ui.selection)}}
    replay.mode = "replay"
    replay.epoch += 1
    replay.playing = false
    ui.touched = true
    ui.dragging = false
    closeModal()
    showReplayFrame(0)
    return true
}
function scheduleReplayStep() {
    clearTimeout(replay.timer)
    if (!replay.playing || replay.mode !== "replay") return
    if (replay.index >= replay.data.frames.length - 1) {pauseReplay(); return}
    const delay = replay.stepSeconds * 1000
    replay.timer = setTimeout(() => {
        if (!replay.playing || replay.mode !== "replay") return
        showReplayFrame(replay.index + 1)
        scheduleReplayStep()
    }, delay)
}
function toggleReplayPlayback() {
    if (replay.mode !== "replay" || replay.data.frames.length < 2) return
    if (replay.playing) {pauseReplay(); return}
    if (replay.index === replay.data.frames.length - 1) showReplayFrame(0)
    replay.playing = true
    renderReplayControls()
    scheduleReplayStep()
}
function seekReplay(index) {
    if (replay.mode !== "replay") return
    pauseReplay()
    showReplayFrame(index)
}
function setReplayStepSeconds(value) {
    const seconds = Number(value)
    if (![0.5, 1, 1.5, 2, 3, 5].includes(seconds)) return
    replay.stepSeconds = seconds
    renderReplayControls()
    if (replay.playing) scheduleReplayStep()
}
function leaveReplay() {
    if (replay.mode !== "replay") return false
    pauseReplay()
    const manual = replay.manual
    state = manual.state
    assets = manual.assets
    undoStack = manual.undoStack
    redoStack = manual.redoStack
    editorPlayer = manual.editorPlayer
    Object.assign(ui, manual.ui)
    ui.selection = new Set(manual.ui.selection)
    ui.touched = true
    replay.mode = "manual"
    replay.manual = null
    replay.epoch += 1
    closeModal()
    render()
    scheduleSave()
    return true
}
function buildReplayRecord() {
    if (!replay.data) throw new Error("記録したリプレイがありません。")
    return copy(replay.data)
}
async function saveReplay() {
    try {
        const legacyBackup = typeof localDeckFile !== "undefined" && localDeckFile && bundledDefinitionsCache === null
        if (!legacyBackup && bundledDefinitionsCache === null) await loadBundledCardDefinitions()
        const fullRecord = buildReplayRecord()
        if (legacyBackup) validateReplayRecord(fullRecord)
        const record = legacyBackup ? fullRecord : compactJsonRecord(fullRecord)
        const blob = new Blob([JSON.stringify(record)], {type: "application/json"})
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = `nijinana_replay_${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.json`
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 15000)
        notify("リプレイを保存しました。「リプレイ読込」で再生できます。")
    } catch (error) {notify(`保存できませんでした。${error.message}`, true)}
}
async function readReplayFile(file) {
    if (!file) return false
    if (replay.recording || replay.mode !== "manual") {notify("記録・再生を終了してから読み込んでください。"); return false}
    const epoch = replay.epoch
    try {
        if (file.size > REPLAY_MAX_BYTES) throw new Error("リプレイは100MBまでです。")
        const serialized = JSON.parse(await file.text())
        if (serialized?.formatVersion === 2 && bundledDefinitionsCache === null) await loadBundledCardDefinitions()
        const record = expandJsonRecord(serialized)
        if (epoch !== replay.epoch || replay.recording || replay.mode !== "manual") throw new Error("操作状態が変わったため、読み込みを中止しました。")
        validateRecord(buildRecord(record))
        replay.data = copy(record)
        replay.index = 0
        replay.epoch += 1
        ui.touched = true
        renderReplayControls()
        scheduleSave()
        notify("リプレイを読み込みました。「再生」で確認できます。")
        return true
    } catch (error) {notify(`読み込めませんでした。${error.message}`, true); return false}
}
function restoreReplayFromBoard(record) {
    replay.data = record.replay ? copy({...record.replay, assets: record.assets}) : null
    replay.recording = false
    replay.index = 0
    replay.epoch += 1
}

function dismissReplayCutIn() {
    if (replay.mode !== "replay") return
    replay.dismissedCutInIndex = replay.index
    renderReplayCutIn()
}
function cutInText(value) {
    if (typeof value !== "string") throw new Error("文章を入力してください。")
    const text = value.trim()
    if (!text || text.length > 300) throw new Error("文章は1〜300文字で入力してください。")
    return text
}
function cutInLabel(text) {return `カットイン：${text.replace(/\s+/g, " ").slice(0, 70)}`}
function commitReplayCutInFrames(frames, index) {
    const next = {...replay.data, frames}
    validateReplayRecord(next)
    validateRecord(buildRecord(next))
    pauseReplay()
    replay.data = next
    replay.epoch += 1
    ui.touched = true
    showReplayFrame(index)
    scheduleSave(true)
    return true
}
function addReplayTextCutIn(value) {
    if (!replay.recording && replay.mode !== "replay") return false
    try {
        const text = cutInText(value)
        if (replay.data.frames.length >= REPLAY_MAX_OPERATIONS + 1) throw new Error(`1つのリプレイは${REPLAY_MAX_OPERATIONS}操作までです。`)
        if (replay.recording) return captureReplayFrame(cutInLabel(text), {text})
        const frame = copy(replay.data.frames[replay.index])
        frame.label = cutInLabel(text)
        frame.delay = 1500
        frame.view.cutIn = {text}
        const frames = [...replay.data.frames]
        frames.splice(replay.index + 1, 0, frame)
        return commitReplayCutInFrames(frames, replay.index + 1)
    } catch (error) {notify(`追加できませんでした。${error.message}`, true); return false}
}
function editReplayTextCutIn(value) {
    if (replay.mode !== "replay" || !replay.data.frames[replay.index]?.view.cutIn) return false
    try {
        const text = cutInText(value)
        const frame = copy(replay.data.frames[replay.index])
        frame.label = cutInLabel(text)
        frame.view.cutIn = {text}
        const frames = [...replay.data.frames]
        frames[replay.index] = frame
        return commitReplayCutInFrames(frames, replay.index)
    } catch (error) {notify(`変更できませんでした。${error.message}`, true); return false}
}
function deleteReplayTextCutIn() {
    if (replay.mode !== "replay" || replay.index === 0 || !replay.data.frames[replay.index]?.view.cutIn) return false
    try {
        const frames = replay.data.frames.filter((_, index) => index !== replay.index)
        return commitReplayCutInFrames(frames, replay.index - 1)
    } catch (error) {notify(`削除できませんでした。${error.message}`, true); return false}
}
function openReplayCutInEditor(edit = false) {
    if (!replay.recording && replay.mode !== "replay") return
    const current = replay.data.frames[replay.index]
    if (edit && (replay.mode !== "replay" || !current?.view.cutIn)) return
    if (replay.mode === "replay") pauseReplay()
    replay.cutInEditor = {edit, data: replay.data, index: replay.index, mode: replay.mode}
    const text = edit ? current.view.cutIn.text : ""
    const position = replay.recording ? "いまの場面の後" : replay.index === 0 ? "最初の操作の前" : `ステップ${replay.index}の後`
    openModal(edit ? "テキストカットインを編集" : "テキストカットインを追加", `<div class="cut-in-editor"><p>${edit ? "このカットインの文章を変更します。" : `${position}に、文章だけの1ステップを挿入します。`}</p><label for="replayCutInText">表示する文章</label><textarea id="replayCutInText" rows="4" maxlength="300" placeholder="例：ここで手札を補充します">${escapeHTML(text)}</textarea><p class="help-note">300文字まで。改行できます。表示時間は「1ステップ」の設定に従います。</p><div class="modal-footer"><button data-action="close-modal">キャンセル</button><button data-action="replay-save-cutin" class="primary">${edit ? "変更を保存" : "追加する"}</button></div></div>`, "replay-cutin")
    byId("replayCutInText").focus?.()
}
function saveReplayCutInFromEditor() {
    const editor = replay.cutInEditor
    if (modalKind !== "replay-cutin" || !editor) return false
    if (editor.data !== replay.data || editor.mode !== replay.mode || (replay.mode === "replay" && editor.index !== replay.index)) {
        notify("再生位置が変わりました。編集画面を開き直してください。", true)
        return false
    }
    const result = editor.edit ? editReplayTextCutIn(byId("replayCutInText").value) : addReplayTextCutIn(byId("replayCutInText").value)
    if (result) {
        closeModal(false)
        replay.cutInEditor = null
        notify(editor.edit ? "カットインを変更しました。" : "カットインを追加しました。")
    }
    return result
}

const replayInspectionPageSize = 24
const replayInspectionUi = {key: "", page: 0}

function syncReplayInspectionPage(inspection) {
    const key = JSON.stringify([replay.index, inspection])
    if (replayInspectionUi.key !== key) {
        replayInspectionUi.key = key
        replayInspectionUi.page = 0
    }
    const pages = Math.max(1, Math.ceil(inspection.cards.length / replayInspectionPageSize))
    replayInspectionUi.page = integer(replayInspectionUi.page, 0, pages - 1, 0)
    return pages
}
function replayInspectionHTML(inspection) {
    if (!inspection || !Array.isArray(inspection.cards)) return ""
    const pages = syncReplayInspectionPage(inspection)
    const start = replayInspectionUi.page * replayInspectionPageSize
    const playerName = state.players[inspection.player]?.name || "プレイヤー"
    const topCard = state.locations[inspection.player]?.deck[0]
    const kindLabel = {top: "上から確認", all: "山札の一覧", card: "カードの確認"}[inspection.kind] || "カードの確認"
    const cards = inspection.cards.slice(start, start + replayInspectionPageSize).map((id, index) => {
        const card = state.cards[id]
        const item = card ? displayCardDefinition(id) : undefined
        const name = item?.name || "カード"
        const face = cardFaceHTML(item || {name}, {textClass: "replay-inspection-text", powerOverride: card?.powerOverride})
        return `<figure class="replay-inspection-card"><span class="replay-inspection-order">${start + index + 1}${id === topCard ? " / 先頭" : ""}</span><div class="replay-inspection-face ${item && textCardType(item) === "channel" ? "card-channel" : ""}">${face}</div><figcaption>${escapeHTML(name)}</figcaption></figure>`
    }).join("")
    const pagination = pages > 1 ? `<div class="replay-inspection-pagination"><span class="replay-inspection-range">${start + 1}〜${Math.min(start + replayInspectionPageSize, inspection.cards.length)}枚目 / 全${inspection.cards.length}枚</span><button class="small" data-action="replay-inspection-prev" ${replayInspectionUi.page === 0 ? "disabled" : ""}>前へ</button><span>${replayInspectionUi.page + 1} / ${pages}</span><button class="small" data-action="replay-inspection-next" ${replayInspectionUi.page + 1 >= pages ? "disabled" : ""}>次へ</button></div>` : ""
    return `<section class="replay-inspection" aria-label="山札で確認したカード"><div class="replay-inspection-heading"><strong>山札で確認したカード</strong><span>${escapeHTML(playerName)} · ${kindLabel} · ${inspection.cards.length}枚</span>${inspection.cards.length ? `<span class="replay-inspection-direction">${inspection.cards[start] === topCard ? "左が先頭" : "左から順に表示"}</span>` : ""}</div>${cards ? `<div class="replay-inspection-cards">${cards}</div>` : `<p class="replay-inspection-empty">確認したカードはすべて移動しました。</p>`}${pagination}</section>`
}

function positionReplayCutIn() {
    const overlay = byId("replayCutIn")
    const bar = byId("replayBar")
    if (!overlay || overlay.hidden || typeof overlay.style?.setProperty !== "function" || typeof bar?.getBoundingClientRect !== "function") return
    const bottom = bar.getBoundingClientRect().bottom
    if (Number.isFinite(bottom)) overlay.style.setProperty("--replay-cut-in-top", `${Math.max(10, Math.ceil(bottom) + 14)}px`)
}

function renderReplayCutIn() {
    const overlay = byId("replayCutIn")
    if (!overlay) return
    const frame = replay.data?.frames[replay.index]
    const previousFrame = replay.data?.frames[replay.index - 1]
    const phaseText = frame && previousFrame && (frame.state.phase ?? 0) !== (previousFrame.state.phase ?? 0)
        ? `${phases[frame.state.phase ?? 0]}フェイズ` : ""
    const cutIn = frame?.view?.cutIn
    const inspection = frame?.view?.inspection
    const hasText = typeof cutIn?.text === "string" && cutIn.text.trim().length > 0
    const hasCards = Array.isArray(inspection?.cards) && inspection.cards.length > 0
    if (replay.mode !== "replay" || replay.dismissedCutInIndex === replay.index || (!hasText && !hasCards && !phaseText)) {
        overlay.hidden = true
        overlay.innerHTML = ""
        replay.cutInKey = ""
        replayInspectionUi.key = ""
        replayInspectionUi.page = 0
        return
    }
    if (hasText || !hasCards) {
        replayInspectionUi.key = ""
        replayInspectionUi.page = 0
    } else syncReplayInspectionPage(inspection)
    const key = JSON.stringify([replay.index, hasText ? cutIn : [phaseText, inspection], hasText ? null : replayInspectionUi.page])
    if (replay.cutInKey !== key) {
        const textOnly = hasText || !hasCards
        const content = hasText
            ? `<p class="replay-cut-in-message">${escapeHTML(cutIn.text)}</p>`
            : `${phaseText ? `<p class="replay-cut-in-message${hasCards ? " replay-phase-message" : ""}">${escapeHTML(phaseText)}</p>` : ""}${hasCards ? replayInspectionHTML(inspection) : ""}`
        overlay.innerHTML = `<section class="replay-cut-in-panel ${textOnly ? "replay-cut-in-text" : "replay-cut-in-cards"}" aria-label="${hasText ? "テキストカットイン" : phaseText ? "フェイズのカットイン" : "カードのカットイン"}"><button class="replay-cut-in-close small" data-action="replay-dismiss-cutin" aria-label="カットインを閉じる">閉じる</button>${content}</section>`
        replay.cutInKey = key
    }
    overlay.hidden = false
    positionReplayCutIn()
}

function handleReplayInspectionAction(action, button) {
    if (!["replay-inspection-prev", "replay-inspection-next"].includes(action)) return false
    const frame = replay.data?.frames[replay.index]
    const inspection = frame?.view?.inspection
    if (replay.mode !== "replay" || replay.dismissedCutInIndex === replay.index || frame?.view?.cutIn || !Array.isArray(inspection?.cards) || button?.disabled) return true
    const pages = syncReplayInspectionPage(inspection)
    const delta = action === "replay-inspection-next" ? 1 : -1
    replayInspectionUi.page = integer(replayInspectionUi.page + delta, 0, pages - 1, 0)
    renderReplayCutIn()
    return true
}

function renderReplayControls() {
    const bar = byId("replayBar")
    if (!bar) {renderReplayCutIn(); return}
    const frames = replay.data?.frames || []
    const operationCount = Math.max(0, frames.length - 1)
    const hasReplay = frames.length > 0
    const replayMode = replay.mode === "replay"
    const index = Math.max(0, Math.min(operationCount, Number(replay.index) || 0))
    bar.className = `replay-bar${replay.recording ? " is-recording" : ""}${replayMode ? " is-playing-replay" : ""}`

    if (replayMode) {
        const frameLabel = index === 0 ? "開始時の盤面" : (frames[index]?.label || `操作 ${index}`)
        const hasCutIn = !!frames[index]?.view?.cutIn
        bar.innerHTML = `<div class="replay-topline"><div class="replay-heading"><span class="replay-mark" aria-hidden="true">▶</span><strong>リプレイ</strong><span class="replay-state">${replay.playing ? "再生中" : "停止中"}</span></div><div class="replay-actions"><button data-action="replay-add-cutin" class="small">テキストを挿入</button>${hasCutIn ? `<button data-action="replay-edit-cutin" class="small">テキストを編集</button><button data-action="replay-delete-cutin" class="small danger">テキストを削除</button>` : ""}<button data-action="replay-save" class="small">リプレイ保存</button><button data-action="replay-exit" class="primary small">操作に戻る</button></div></div>
            <div class="replay-playback"><div class="replay-transport"><button data-action="replay-prev" class="small" ${index === 0 ? "disabled" : ""}>前へ</button><button data-action="replay-play-pause" class="primary small" ${operationCount === 0 ? "disabled" : ""}>${replay.playing ? "一時停止" : "再生"}</button><button data-action="replay-next" class="small" ${index >= operationCount ? "disabled" : ""}>次へ</button></div><div class="replay-timeline"><input id="replaySeek" type="range" min="0" max="${operationCount}" step="1" value="${index}" aria-label="再生位置" aria-valuetext="${index} / ${operationCount}：${escapeHTML(frameLabel)}" ${operationCount === 0 ? "disabled" : ""}><span class="replay-position">${index}<span> / ${operationCount}</span></span></div><label class="replay-step-time" for="replayStepSeconds">1ステップ<select id="replayStepSeconds">${[0.5, 1, 1.5, 2, 3, 5].map(seconds => `<option value="${seconds}" ${Number(replay.stepSeconds ?? 1) === seconds ? "selected" : ""}>${seconds.toFixed(1)}秒</option>`).join("")}</select></label></div>
            <div class="replay-caption"><span class="replay-operation" title="${escapeHTML(frameLabel)}">${escapeHTML(frameLabel)}</span><span class="replay-return-note">「操作に戻る」で元の盤面へ</span></div>`
        renderReplayCutIn()
        return
    }

    if (replay.recording) {
        bar.innerHTML = `<div class="replay-topline"><div class="replay-heading"><span class="replay-record-dot" aria-hidden="true"></span><strong>記録中</strong><span class="replay-state" role="status">${operationCount}操作</span></div><div class="replay-actions"><button data-action="replay-add-cutin" class="small">テキストカットイン</button><button data-action="replay-stop-recording" class="small replay-stop">記録終了</button></div></div>`
        renderReplayCutIn()
        return
    }

    bar.innerHTML = `<div class="replay-topline"><div class="replay-heading"><span class="replay-mark" aria-hidden="true">▶</span><strong>リプレイ</strong>${hasReplay ? `<span class="replay-state">${operationCount}操作</span>` : `<span class="replay-state">盤面の操作を記録</span>`}</div><div class="replay-actions"><button data-action="replay-record" class="small"><span class="replay-record-dot" aria-hidden="true"></span>記録開始</button><button data-action="replay-enter" class="small" ${hasReplay ? "" : "disabled"}>再生</button><button data-action="replay-save" class="small" ${hasReplay ? "" : "disabled"}>リプレイ保存</button><button data-action="replay-load" class="small">リプレイ読込</button></div></div>`
    renderReplayCutIn()
}

// REPLAY_END
function visiblePlayerIds() {return state.showOpponent ? playerIds : ["p1"]}
function isZoneVisible(player, zone) {return player === "p1" || state.showOpponent || zone === "colorline" || zone.startsWith("niji_")}
function normalizePlayerView() {
    state.showOpponent = state.showOpponent === true
    if (!state.showOpponent) {
        state.active = "p1"
        editorPlayer = "p1"
        ui.selection = new Set(selectedIds().filter(id => {
            const place = where(id)
            return place && isZoneVisible(place.player, place.zone)
        }))
    }
    if (!playerIds.includes(ui.movePlayer)) ui.movePlayer = "p1"
    if (!isZoneVisible(ui.movePlayer, ui.moveZone)) ui.moveZone = "colorline"
}
function notify(message, error = false) {
    const element = byId("toast")
    element.textContent = message
    element.classList.toggle("error", error)
    element.style.display = "block"
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {element.style.display = "none"}, error ? 6500 : 3300)
}
function zoneById(id) {return state.zones.find(zone => zone.id === id)}
function where(id) {
    for (const player of playerIds) {
        for (const zone of state.zones) {
            const index = state.locations[player][zone.id].indexOf(id)
            if (index >= 0) return {player, zone: zone.id, index}
        }
    }
    return null
}
function definition(id) {return state.catalog[state.cards[id].definition]}
function displayCardDefinition(id) {
    const item = definition(id)
    const power = state.cards[id].powerOverride
    return textCardType(item) === "liver" && power !== undefined && power !== null ? {...item, power} : item
}
function setSelectedPower(value) {
    if (replay.mode === "replay") return false
    const ids = selectedIds()
    if (!ids.length || !ids.every(id => !colorForCard(id) && textCardType(definition(id)) === "liver")) return false
    if (value !== null && !((typeof value === "number" && Number.isSafeInteger(value)) || (typeof value === "string" && /^\d+$/.test(value.trim())))) {
        notify("パワーは0〜999999の整数で入力してください。", true)
        return false
    }
    const power = value === null ? null : Number(value)
    if (power !== null && (!Number.isSafeInteger(power) || power < 0 || power > 999999)) {
        notify("パワーは0〜999999の整数で入力してください。", true)
        return false
    }
    if (ids.every(id => power === null ? state.cards[id].powerOverride == null : state.cards[id].powerOverride === power)) return true
    return transact(power === null ? "選択したライバーのパワーを元に戻す" : `選択したライバーのパワーを${power}に変更`, () => {
        for (const id of ids) {
            if (power === null) delete state.cards[id].powerOverride
            else state.cards[id].powerOverride = power
        }
    })
}
function visible(id, place = where(id)) {
    const card = state.cards[id]
    return !!card && !!place && !card.faceDown && !(place.zone === "hand" && place.player !== state.active && !ui.bothHands)
}
function selectedIds() {return [...ui.selection].filter(id => Object.hasOwn(state.cards, id))}
function syncSelectionTab() {
    const count = selectedIds().length
    if (renderedSelectionCount > 0 && count === 0) ui.tab = "operation"
    renderedSelectionCount = count
}
function integer(value, minimum, maximum, fallback = minimum) {
    const number = Number(value)
    return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, Math.trunc(number))) : fallback
}
function logAction(label) {
    state.log.push({time: new Date().toISOString(), label})
    state.log = state.log.slice(-200)
}
function transact(label, operation, {recordLog = true} = {}) {
    if (replay.mode === "replay") return false
    const previous = copy(state)
    try {
        operation()
        checkState(state, assets)
        if (appPage === "deck") {ui.touched = true; render(); scheduleSave(); return true}
        undoStack.push(previous)
        if (undoStack.length > 80) undoStack.shift()
        redoStack = []
        if (recordLog) logAction(label)
        captureReplayFrame(label)
        ui.touched = true
        ui.selection = new Set(selectedIds())
        render()
        scheduleSave()
        return true
    } catch (error) {
        state = previous
        console.error("Operation failed", error)
        render()
        notify(`操作を取り消しました。${error.message}`, true)
        return false
    }
}
function clearHistory() {
    if (!state.log.length) return false
    return transact("履歴を初期化", () => {state.log = []}, {recordLog: false})
}
function undo() {
    if (replay.mode === "replay") return
    if (!undoStack.length) return
    redoStack.push(copy(state))
    state = undoStack.pop()
    captureReplayFrame("操作を元に戻す")
    ui.selection.clear()
    ui.touched = true
    render()
    scheduleSave()
}
function redo() {
    if (replay.mode === "replay") return
    if (!redoStack.length) return
    undoStack.push(copy(state))
    state = redoStack.pop()
    captureReplayFrame("操作をやり直す")
    ui.selection.clear()
    ui.touched = true
    render()
    scheduleSave()
}
function randomBelow(maximum) {
    const buffer = new Uint32Array(1)
    const limit = Math.floor(4294967296 / maximum) * maximum
    do {crypto.getRandomValues(buffer)} while (buffer[0] >= limit)
    return buffer[0] % maximum
}
function shuffleArray(array) {
    for (let index = array.length - 1; index > 0; index -= 1) {
        const target = randomBelow(index + 1)
        const temporary = array[index]
        array[index] = array[target]
        array[target] = temporary
    }
}
function moveRaw(ids, player, destination, position = "last") {
    const valid = [...new Set(ids)].filter(id => Object.hasOwn(state.cards, id))
    if (destination === "channel" || valid.some(id => where(id)?.zone === "channel")) throw new Error("チャンネルはデッキ編集で設定してください。")
    if (!playerIds.includes(player) || !zoneById(destination)) throw new Error("移動先のゾーンがありません。")
    if (Object.hasOwn(underCardParents, destination)) requireUnderCards(valid, player, destination)
    const target = state.locations[player][destination]
    if (destination === "field" && target.filter(id => !valid.includes(id)).length + valid.length > FIELD_CARD_LIMIT) {
        throw new Error(`フィールドに置けるカードは${FIELD_CARD_LIMIT}枚までです。`)
    }
    const origins = valid.map(id => where(id))
    for (const id of valid) {
        const place = where(id)
        state.locations[place.player][place.zone].splice(place.index, 1)
    }
    for (const sourcePlayer of new Set(origins.filter(place => place.zone === "stage").map(place => place.player))) {
        discardUnderCardsRaw(sourcePlayer, "stage")
    }
    if (destination === "set" || destination === "stage") {
        for (const id of valid) {
            if (destination === "stage") discardUnderCardsRaw(player, "stage")
            for (const previousId of target.splice(0)) {
                state.locations[player].discard.unshift(previousId)
                state.cards[previousId].faceDown = false
                state.cards[previousId].rotated = false
            }
            target.push(id)
            state.cards[id].faceDown = zoneById(destination).hidden
            if (zoneById(destination).mode === "pile") state.cards[id].rotated = false
        }
        return
    }
    if (destination === "discard") target.unshift(...valid.slice().reverse())
    else if (position === "first") target.unshift(...valid)
    else target.push(...valid)
    for (const id of valid) {
        state.cards[id].faceDown = zoneById(destination).hidden
        if (destination === "hand" || Object.hasOwn(underCardParents, destination) || zoneById(destination).mode === "pile") state.cards[id].rotated = false
    }
}
function reorderZone(ids, player, zone, index, finalPosition = false) {
    if (!playerIds.includes(player) || !zoneById(zone)) return false
    const current = state.locations[player][zone]
    const chosen = new Set(ids)
    const moving = current.filter(id => chosen.has(id))
    if (!moving.length || moving.length !== chosen.size) return false
    const boundary = integer(index, 0, current.length, current.length)
    const remaining = current.filter(id => !chosen.has(id))
    const insertion = finalPosition ? Math.min(boundary, remaining.length)
        : boundary - current.slice(0, boundary).filter(id => chosen.has(id)).length
    const next = [...remaining.slice(0, insertion), ...moving, ...remaining.slice(insertion)]
    if (next.every((id, position) => id === current[position])) return false
    return transact(`${state.players[player].name}の${zoneById(zone).label}を並べ替え`, () => {
        state.locations[player][zone] = next
    })
}
function moveCards(ids, player, destination, position = "last") {
    if (!ids.length || !playerIds.includes(player) || !zoneById(destination)) return
    if (destination === "channel" || ids.some(id => where(id)?.zone === "channel")) return notify("チャンネルはデッキ編集で設定してください。")
    if (ids.some(id => colorForCard(id)) && destination !== "colorline" && !destination.startsWith("niji_")) return notify("カラーカードはカラーラインかにじエリアへ移動してください。")
    if (ids.every(id => where(id)?.player === player && where(id)?.zone === destination)) {
        return reorderZone(ids, player, destination, position === "first" ? 0 : state.locations[player][destination].length)
    }
    transact(`${ids.length}枚を${state.players[player].name}の${zoneById(destination).label}へ移動`, () => moveRaw(ids, player, destination, position))
}
function dropCardsAt(ids, player, destination, boundary, allowPileReorder = false) {
    if (!ids.length || !playerIds.includes(player) || !zoneById(destination)) return false
    if (destination === "channel" || ids.some(id => where(id)?.zone === "channel")) {
        notify("チャンネルはデッキ編集で設定してください。")
        return false
    }
    if (ids.some(id => colorForCard(id)) && destination !== "colorline" && !destination.startsWith("niji_")) {
        notify("カラーカードはカラーラインかにじエリアへ移動してください。")
        return false
    }
    const zone = zoneById(destination)
    const current = state.locations[player][destination]
    if (ids.every(id => where(id)?.player === player && where(id)?.zone === destination)) {
        if ((zone.mode === "pile" && !allowPileReorder) || destination === "set" || destination === "stage") return false
        return reorderZone(ids, player, destination, boundary)
    }
    if (destination === "discard") return transact(`${ids.length}枚を${state.players[player].name}のログへ移動`, () => moveRaw(ids, player, destination))
    if (destination === "set" || destination === "stage") return transact(`${ids.length}枚を${state.players[player].name}の${zone.label}へ移動`, () => moveRaw(ids, player, destination))
    const bounded = integer(boundary, 0, current.length, current.length)
    const insertion = bounded - current.slice(0, bounded).filter(id => ids.includes(id)).length
    const retained = ids.filter(id => where(id)?.player === player && where(id)?.zone === destination)
        .map(id => [id, {faceDown: state.cards[id].faceDown, rotated: state.cards[id].rotated}])
    return transact(`${ids.length}枚を${state.players[player].name}の${zone.label}へ移動`, () => {
        moveRaw(ids, player, destination)
        const moved = current.splice(current.length - ids.length, ids.length)
        current.splice(insertion, 0, ...moved)
        for (const [id, appearance] of retained) Object.assign(state.cards[id], appearance)
    })
}
function dropCardsInNiji(ids, player) {
    if (replay.mode === "replay" || !playerIds.includes(player)) return false
    const moving = [...new Set(ids)].filter(id => Object.hasOwn(state.cards, id))
    if (!moving.length) return false
    if (moving.some(id => !colorForCard(id))) {
        notify("にじエリアにはカラーカードを置いてください。")
        return false
    }
    const changed = moving.filter(id => {
        const place = where(id)
        return place?.player !== player || place?.zone !== `niji_${colorForCard(id).toLowerCase()}` || state.cards[id].faceDown || state.cards[id].rotated
    })
    if (!changed.length) return false
    return transact(`${moving.length}枚を${state.players[player].name}のにじエリアへ移動`, () => {
        for (const id of changed) {
            moveRaw([id], player, `niji_${colorForCard(id).toLowerCase()}`)
            state.cards[id].faceDown = false
            state.cards[id].rotated = false
        }
    })
}
function movePileSelection(sourceZone, destination, side = "self", sourceCard = null, position = "last") {
    if (!["deck", "discard", ...Object.keys(underCardParents)].includes(sourceZone)) return false
    const targetZone = destination === "field-rotated" ? "field" : destination
    const allowed = ["hand", "field", "set", "stage", ...Object.keys(underCardParents).filter(zone => zone !== sourceZone), "deck", ...(sourceZone === "discard" ? [] : ["discard"])]
    if (!allowed.includes(targetZone)) return false
    const inspection = inspectContext?.zone === sourceZone && (modalKind === "zone" || (modalKind === "preview" && previewReturnContext === inspectContext)) ? inspectContext : null
    const observed = inspection ? new Set(inspectorIds()) : null
    const moving = (sourceCard ? [sourceCard] : selectedIds()).filter(id => {
        const place = where(id)
        const stageParent = inspection?.zone === "stage_under" && place?.player === inspection.player && place.zone === "stage"
        return (place?.zone === sourceZone || stageParent) && !colorForCard(id) && (!observed || observed.has(id))
    })
    if (!moving.length) {notify("移動するカードを選択してください。"); return false}
    const targetPlayer = side === "opponent" ? playerIds.find(player => player !== state.active) : state.active
    const groups = side === "source" ? playerIds.map(player => [player, moving.filter(id => where(id).player === player)]) : [[targetPlayer, moving]]
    const previousSnapshot = inspection?.snapshot
    const removeFromInspection = previousSnapshot && (targetZone !== sourceZone || (sourceZone === "deck" && position === "last") || groups.some(([player]) => player !== inspection.player))
    const succeeded = transact(`${moving.length}枚を${side === "source" ? "元のプレイヤー" : state.players[targetPlayer].name}の${zoneById(targetZone).label}${destination === "field-rotated" ? "（横）" : ""}へ移動`, () => {
        for (const [player, ids] of groups) if (ids.length) {
            moveRaw(ids, player, targetZone, position)
            if (targetZone === "field") for (const id of ids) state.cards[id].rotated = destination === "field-rotated"
        }
        if (removeFromInspection) inspection.snapshot = previousSnapshot.filter(id => !moving.includes(id))
    })
    if (!succeeded) {
        if (previousSnapshot) {
            inspection.snapshot = previousSnapshot
            if (inspectContext === inspection && modalKind === "zone") renderZoneInspector()
        }
        return false
    }
    ui.selection.clear()
    if (sourceCard && modalKind === "preview") closeModal()
    refreshSelectionUI()
    return true
}
function moveDeckSelection(destination, rotated = false, sourceCard = null, position = "last") {
    if (!zoneById(destination) || destination === "channel" || destination === "colorline" || destination.startsWith("niji_")) return
    const inspectingDeck = modalKind === "zone" && inspectContext?.zone === "deck"
    const displayed = inspectingDeck ? new Set(inspectContext.limit === null ? state.locations[inspectContext.player].deck : inspectContext.snapshot) : null
    const moving = (sourceCard ? [sourceCard] : selectedIds()).filter(id => where(id)?.zone === "deck" && !colorForCard(id) && (!displayed || (displayed.has(id) && where(id).player === inspectContext.player)))
    if (!moving.length) return notify("山札のカードを選択してください。")
    const grouped = playerIds.map(player => [player, moving.filter(id => where(id).player === player)])
    const inspection = inspectingDeck ? inspectContext : null
    const previousSnapshot = inspection?.snapshot
    const removeFromInspection = previousSnapshot && (destination !== "deck" || position === "last")
    if (!transact(`山札の${moving.length}枚を${rotated && destination === "field" ? "横向きで" : ""}${zoneById(destination).label}へ移動`, () => {
        for (const [player, ids] of grouped) if (ids.length) {
            moveRaw(ids, player, destination, position)
            if (destination === "field") for (const id of ids) state.cards[id].rotated = rotated === true
        }
        if (removeFromInspection) inspection.snapshot = previousSnapshot.filter(id => !moving.includes(id))
    })) {
        if (removeFromInspection) {
            inspection.snapshot = previousSnapshot
            if (inspectContext === inspection && modalKind === "zone") renderZoneInspector()
        }
        return
    }
    ui.selection.clear()
    if (sourceCard && modalKind === "preview") closeModal()
    refreshSelectionUI()
}
function draw(player = state.active, requested = playerDeckCount(player, "drawCount")) {
    const count = Math.min(integer(requested, 1, 500), state.locations[player].deck.length)
    if (!count) return notify("山札が空です。")
    transact(`${state.players[player].name}が${count}枚ドロー`, () => moveRaw(state.locations[player].deck.slice(0, count), player, "hand"))
    if (count < requested) notify(`山札の残り${count}枚を引きました。勝敗は判定しません。`)
}
function shuffleDeck(player = state.active) {
    if (!state.locations[player].deck.length) return notify("山札が空です。")
    return transact(`${state.players[player].name}の山札をシャッフル`, () => {
        shuffleArray(state.locations[player].deck)
        for (const id of state.locations[player].deck) state.cards[id].faceDown = true
    })
}
function operateSelectedDeck(operation, player, requested) {
    if (!playerIds.includes(player) || !selectedIds().some(id => where(id)?.player === player && where(id)?.zone === "deck")) return
    const count = integer(requested, 1, 500)
    const deck = state.locations[player].deck
    if (!deck.length) return notify("山札が空です。")
    if (operation === "peek") return inspectZone(player, "deck", count)
    if (operation === "shuffle") {
        if (!shuffleDeck(player)) return
    } else if (operation === "draw") draw(player, count)
    else if (operation === "discard") {
        const moving = deck.slice(0, count)
        if (!transact(`${state.players[player].name}の山札の上から${moving.length}枚をログへ移動`, () => moveRaw(moving, player, "discard"))) return
    } else return
    ui.selection.clear()
    const top = state.locations[player].deck[0]
    if (top) ui.selection.add(top)
    ui.movePlayer = player
    refreshSelectionUI()
}
function shuffleColorCards() {
    const lines = playerIds.map(player => {
        const line = state.locations[player].colorline
        return {player, line, colors: line.filter(id => colorForCard(id))}
    }).filter(({colors}) => colors.length >= 2)
    if (!lines.length) {notify("カラーラインにカラーカードが2枚以上必要です。"); return false}
    return transact("両側のカラーカードをシャッフル", () => {
        for (const {player, line, colors} of lines) {
            shuffleArray(colors)
            let index = 0
            state.locations[player].colorline = line.map(id => colorForCard(id) ? colors[index++] : id)
        }
    })
}
function readyField() {
    transact(`${state.players[state.active].name}のフィールドをすべて縦向きに変更`, () => {
        for (const zone of state.zones.filter(zone => zone.id === "field")) {
            for (const id of state.locations[state.active][zone.id]) state.cards[id].rotated = false
        }
    })
}
function resetBoard() {
    const restored = transact("両側の盤面を初期状態に戻す", () => {
        for (const player of playerIds) createDeckRaw(player, state.decklists[player])
        for (const player of playerIds) resetColorCards(player)
        state.turn = 1
        state.phase = 0
        state.active = "p1"
    })
    if (!restored) return
    ui.selection.clear()
    ui.tab = "operation"
    ui.movePlayer = "p1"
    ui.moveZone = "field"
    ui.position = "last"
    ui.dragging = false
    closeModal()
    render()
    notify("初期盤面に戻しました。「元に戻す」で取り消せます。")
}
function redeal() {
    const player = state.active
    if (!state.zones.some(zone => zone.id !== "channel" && state.locations[player][zone.id].some(id => !colorForCard(id)))) return notify("引き直せるカードがありません。先にデッキを登録してください。")
    transact(`${state.players[player].name}の初期配置を作成（${ui.initialCount}枚指定）`, () => {
        const ids = state.zones.filter(zone => zone.id !== "channel").flatMap(zone => state.locations[player][zone.id].filter(id => !colorForCard(id)))
        moveRaw(ids, player, "deck")
        for (const id of ids) {
            state.cards[id].counter = 0
            state.cards[id].note = ""
            state.cards[id].rotated = false
            delete state.cards[id].powerOverride
        }
        shuffleArray(ids)
        let index = 0
        state.locations[player].deck = state.locations[player].deck.map(id => colorForCard(id) ? id : ids[index++])
        moveRaw(ids.slice(0, ui.initialCount), player, "hand")
        for (const meter of state.players[player].meters) meter.value = 0
    })
}
function createDeckRaw(player, list, channelDefinition = state.channelDefinitions[player] || "") {
    if (list.some(item => isColorDefinition(state.catalog[item.definition]))) throw new Error("Color cards cannot enter a deck list.")
    if (channelDefinition && (!state.catalog[channelDefinition] || isColorDefinition(state.catalog[channelDefinition]))) throw new Error("Invalid channel definition.")
    const mainList = list.filter(item => item.definition !== channelDefinition && textCardType(state.catalog[item.definition]) !== "channel")
    for (const zone of state.zones) {
        const colors = state.locations[player][zone.id].filter(id => colorForCard(id))
        for (const id of state.locations[player][zone.id]) if (!colorForCard(id)) delete state.cards[id]
        state.locations[player][zone.id] = colors
    }
    state.decklists[player] = copy(mainList)
    state.channelDefinitions[player] = channelDefinition
    for (const item of mainList) {
        for (let index = 0; index < item.count; index += 1) {
            const id = uid("card")
            state.cards[id] = {definition: item.definition, faceDown: true, rotated: false, counter: 0, note: ""}
            state.locations[player].deck.push(id)
        }
    }
    if (channelDefinition) {
        const id = uid("card")
        state.cards[id] = {definition: channelDefinition, faceDown: false, rotated: false, counter: 0, note: ""}
        state.locations[player].channel.push(id)
    }
    for (const meter of state.players[player].meters) meter.value = 0
}
function demo() {
    if ((Object.values(state.catalog).some(item => !isColorDefinition(item)) || Object.entries(state.cards).some(([id, card]) => !card.faceDown || card.note || card.counter || card.rotated || where(id)?.zone !== "colorline")) && !confirm("現在のカード登録と盤面を動作確認用デモに置き換えます。必要なら先にJSON保存してください。")) return
    transact("仮カードによる動作確認用デモを作成", () => {
        const showOpponent = state.showOpponent
        state = blankState()
        state.showOpponent = showOpponent
        const list = []
        for (let index = 1; index <= 6; index += 1) {
            const id = uid("definition")
            state.catalog[id] = {name: `仮カード ${String(index).padStart(2, "0")}`, text: "動作確認用の仮カードです。公式カードの名前や効果ではありません。", asset: ""}
            list.push({definition: id, count: 3})
        }
        const channelDefinition = uid("definition")
        state.catalog[channelDefinition] = {name: "仮チャンネル", text: "動作確認用の横長カードです。公式カードではありません。", asset: ""}
        for (const player of visiblePlayerIds()) {
            createDeckRaw(player, list, channelDefinition)
            shuffleArray(state.locations[player].deck)
            moveRaw(state.locations[player].deck.slice(0, 4), player, "hand")
            moveRaw(state.locations[player].deck.slice(0, 1), player, "field")
            moveRaw(state.locations[player].deck.slice(0, 1), player, "set")
            moveRaw(state.locations[player].deck.slice(0, 1), player, "niji_r")
        }
    })
    notify("仮カードを各エリアに置きました。デモの枚数や配置は動作確認用です。")
}
// LIVER_CARD_DETAILS_START
function textCardType(item) {
    return item.cardType ?? (item.isLiver ? "liver" : "other")
}
function liverCardColors(item) {
    if (textCardType(item) !== "liver" || isColorDefinition(item) || !Array.isArray(item.colors)) return []
    return nijiColors.filter(color => item.colors.includes(color))
}
function liverColorBandsHTML(item) {
    const colors = liverCardColors(item)
    if (!colors.length) return ""
    const description = `ライバーの色：${colors.map(color => colorNames[color]).join("・")}`
    return `<span class="liver-color-bands" role="img" aria-label="${escapeHTML(description)}" title="${escapeHTML(description)}">${colors.map(color => `<span class="liver-color-band color-${color.toLowerCase()}" style="grid-row:${nijiColors.indexOf(color) + 1}" aria-hidden="true"></span>`).join("")}</span>`
}
function cardTypeSideLabel(item) {
    const type = textCardType(item)
    return type === "event" ? "EVENT" : type === "stage" ? "STAGE" : ""
}
function cardTypeSideLabelHTML(item) {
    const label = cardTypeSideLabel(item)
    return label ? `<span class="card-type-side-label" aria-label="${label === "EVENT" ? "イベントカード" : "ステージカード"}">${label}</span>` : ""
}
function textCardFaceHTML(item, className = "card-body", powerOverride = undefined) {
    const type = textCardType(item)
    const cost = type === "channel" || item.cost === undefined || item.cost === null ? "" : `<span class="text-card-stat text-card-cost" title="レベル ${escapeHTML(item.cost)}">${escapeHTML(item.cost)}</span>`
    const classes = cardClasses(item)
    const cardClass = classes.length ? `<span class="text-card-stat text-card-class${classes.length > 2 ? " text-card-class-compact" : ""}" title="クラス ${escapeHTML(classes.join("・"))}">${escapeHTML(cardClassInitials(classes))}</span>` : ""
    const powerValue = powerOverride === undefined ? item.power : powerOverride
    const power = type === "liver" && powerValue !== undefined && powerValue !== null ? `<span class="text-card-stat text-card-power" title="パワー ${escapeHTML(powerValue)}">${escapeHTML(powerValue)}</span>` : ""
    return `<span class="${className} text-card-face">${cost}${cardClass}<span class="card-symbol" aria-hidden="true">◇</span><strong class="text-card-name">${escapeHTML(item.name)}</strong>${liverColorBandsHTML(item)}${cardTypeSideLabelHTML(item)}${power}</span>`
}
function liverImageFaceHTML(item, imageHtml, powerOverride = undefined) {
    const type = textCardType(item)
    if (isColorDefinition(item)) return imageHtml
    const level = type !== "channel" && item.cost !== undefined && item.cost !== null
        ? `<span class="liver-image-cost" title="レベル ${escapeHTML(item.cost)}">${escapeHTML(item.cost)}</span>` : ""
    const powerValue = powerOverride ?? item.power
    const power = type === "liver" && powerValue !== undefined && powerValue !== null
        ? `<span class="liver-image-power" title="パワー ${escapeHTML(powerValue)}">${escapeHTML(powerValue)}</span>` : ""
    const marks = liverColorBandsHTML(item) + cardTypeSideLabelHTML(item)
    return level || power || marks ? `<span class="liver-image-face">${imageHtml}${marks}${level}${power}</span>` : imageHtml
}
function cardDetailFields(item = {}, definitionId = "") {
    const type = textCardType(item)
    const inputId = field => definitionId ? `cardDetail_${definitionId}_${field}` : {cost: "newCardCost", className: "newCardClass", cardType: "newCardType", power: "newCardPower", colors: "newCardColors", tags: "newCardTags", restriction: "newCardRestriction"}[field]
    const attributes = field => `id="${inputId(field)}"${definitionId ? ` data-catalog-detail="${field}" data-definition="${definitionId}"` : ""}`
    const selectedClasses = cardClasses(item)
    const legacyClasses = selectedClasses.filter(value => !textCardClasses.includes(value))
    const classes = textCardClasses.map(value => `<label class="card-color-choice"><input type="checkbox" value="${value}" ${definitionId ? `data-catalog-class data-definition="${definitionId}"` : ""} ${selectedClasses.includes(value) ? "checked" : ""}>${value}</label>`).join("")
    const classFields = `<fieldset id="${inputId("className")}" class="card-color-fields"><legend>クラス <span>複数選択可</span></legend><div class="card-color-choices">${classes}</div>${legacyClasses.length ? `<p class="help-note">旧設定：${escapeHTML(legacyClasses.join("・"))}</p>` : ""}</fieldset>`
    const types = Object.entries(textCardTypes).map(([value, label]) => `<option value="${value}" ${type === value ? "selected" : ""}>${label}</option>`).join("")
    const selectedColors = Array.isArray(item.colors) ? item.colors : []
    const colors = nijiColors.map(color => {
        const colorId = definitionId ? `cardDetail_${definitionId}_color_${color}` : `newCardColor_${color}`
        const data = definitionId ? `data-catalog-color="${color}" data-definition="${definitionId}"` : `data-new-card-color="${color}"`
        return `<label class="card-color-choice"><input id="${colorId}" type="checkbox" ${data} value="${color}" aria-label="${colorNames[color]}（${color}）" ${selectedColors.includes(color) ? "checked" : ""} ${type === "liver" ? "" : "disabled"}><span class="card-color-swatch color-${color.toLowerCase()}" aria-hidden="true"></span><span>${colorNames[color]}</span></label>`
    }).join("")
    return `<div class="card-detail-fields ${definitionId ? "catalog-card-details" : "new-text-card-details"}"><label>カード種別<select ${attributes("cardType")}>${types}</select></label><label>レベル<input ${attributes("cost")} type="number" min="0" max="999" step="1" value="${type === "channel" ? "" : (item.cost ?? "")}" placeholder="${type === "channel" ? "レベルなし" : "未設定"}" ${type === "channel" ? "disabled" : ""}></label><label>パワー<input ${attributes("power")} type="number" min="0" max="999999" step="1" value="${item.power ?? ""}" placeholder="未設定" ${type === "liver" ? "" : "disabled"}></label></div>${classFields}<label class="card-tag-field">タグ（カンマ区切り・#なし）<input ${attributes("tags")} type="text" maxlength="2000" value="${escapeHTML((item.tags || []).join(", "))}" placeholder="囚人, JK" aria-label="カードのタグ（カンマ区切り・#なし）" ${cardTypeSupportsTags(type) ? "" : "disabled"}></label><label class="card-tag-field">限定（カンマ区切り・#なし）<input ${attributes("restriction")} type="text" maxlength="2000" value="${escapeHTML(item.restriction || "")}" placeholder="同じ, 学園, 月ノ美兎" aria-label="カードの限定（カンマ区切り・#なし）"></label><fieldset id="${inputId("colors")}" class="card-color-fields" ${type === "liver" ? "" : "disabled"}><legend>ライバーの色 <span>複数選択可</span></legend><div class="card-color-choices">${colors}</div></fieldset>`
}
function readCardDetailColors(definitionId = "") {
    const selector = definitionId ? `[data-catalog-color][data-definition="${definitionId}"]:checked` : "[data-new-card-color]:checked"
    return parseCardDetail("colors", [...document.querySelectorAll(selector)].map(element => element.dataset.catalogColor || element.dataset.newCardColor))
}
function readCardDetailClasses(definitionId = "") {
    const id = definitionId ? `cardDetail_${definitionId}_className` : "newCardClass"
    return [...byId(id).querySelectorAll("input:checked")].map(element => element.value).join(",")
}
function syncCardDetailFields(item, definitionId = "") {
    const type = textCardType(item)
    const inputId = field => definitionId ? `cardDetail_${definitionId}_${field}` : {cost: "newCardCost", power: "newCardPower", colors: "newCardColors", tags: "newCardTags"}[field]
    const cost = byId(inputId("cost")), power = byId(inputId("power")), colors = byId(inputId("colors")), tags = byId(inputId("tags"))
    if (cost) {
        cost.disabled = type === "channel"
        cost.placeholder = type === "channel" ? "レベルなし" : "未設定"
        if (type === "channel") cost.value = ""
        else if (definitionId) cost.value = item.cost ?? ""
    }
    if (power) power.disabled = type !== "liver"
    if (colors) colors.disabled = type !== "liver"
    if (tags) tags.disabled = !cardTypeSupportsTags(type)
    for (const color of nijiColors) {
        const input = byId(definitionId ? `cardDetail_${definitionId}_color_${color}` : `newCardColor_${color}`)
        if (input) input.disabled = type !== "liver"
    }
}
function parseCardDetail(field, raw) {
    if (field === "tags") return normalizeCardTags(raw)
    if (field === "restriction") return normalizeCardRestriction(raw)
    if (field === "colors") {
        if (!Array.isArray(raw) || raw.length > nijiColors.length || new Set(raw).size !== raw.length || raw.some(color => !nijiColors.includes(color))) throw new Error("ライバーの色は7色から選んでください。")
        return nijiColors.filter(color => raw.includes(color))
    }
    if (typeof raw !== "string") throw new Error("入力値が正しくありません。")
    const value = raw.trim()
    if (field === "className") {
        const classes = splitCardClasses(value)
        if (classes.some(name => !textCardClasses.includes(name))) throw new Error("クラスは太陽・月・彗星・星から選んでください。")
        return classes.join(",")
    }
    if (field === "cardType") {
        if (!Object.hasOwn(textCardTypes, value)) throw new Error("カード種別を選んでください。")
        return value
    }
    if (!["cost", "power"].includes(field)) throw new Error("編集できない項目です。")
    if (value === "") return null
    const maximum = field === "cost" ? 999 : 999999
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > maximum) throw new Error(`${field === "cost" ? "レベル" : "パワー"}は0〜${maximum}の整数で入力してください。`)
    return Number(value)
}
function updateCatalogCardDetail(id, field, raw) {
    const item = state.catalog[id]
    if (replay.mode === "replay" || !Object.hasOwn(state.catalog, id) || isColorDefinition(item) || !["cost", "className", "cardType", "power", "colors", "tags", "restriction"].includes(field) || (field === "cost" && textCardType(item) === "channel") || (["power", "colors"].includes(field) && textCardType(item) !== "liver") || (field === "tags" && !cardTypeSupportsTags(textCardType(item)))) return false
    try {
        const value = parseCardDetail(field, raw)
        if (field === "cardType" && (value === "channel") !== (textCardType(item) === "channel") &&
            (savedDeckUsesDefinition(id) || deckManagerUsesDefinition(id) || playerIds.some(player => state.channelDefinitions[player] === id || state.decklists[player].some(entry => entry.definition === id)))) {
            throw new Error("デッキからこのカードを外してから、チャンネルとの種別変更を行ってください。")
        }
        const unchanged = ["colors", "tags"].includes(field) ? JSON.stringify(item[field] || []) === JSON.stringify(value) : item[field] === value
        if (unchanged && !(field === "cardType" && (item.isLiver !== undefined || (value === "channel" && item.cost !== null)))) return true
        return transact("カードの情報を変更", () => {
            state.catalog[id][field] = value
            if (field === "cardType") {
                delete state.catalog[id].isLiver
                if (value === "channel") state.catalog[id].cost = null
            }
        })
    } catch (error) {notify(error.message, true); return false}
}

// LIVER_CARD_DETAILS_END
// CARD_IMAGE_CACHE_START
// Render short Blob URLs while keeping the original embedded images for saves.
const cardImageURLs = new Map()

function releaseCardImageURL(assetId) {
    const cached = cardImageURLs.get(assetId)
    if (!cached) return
    try { URL.revokeObjectURL(cached.url) } catch {}
    cardImageURLs.delete(assetId)
}

function cachedCardImageURL(assetId) {
    const data = typeof assetId === "string" && Object.hasOwn(assets, assetId) ? assets[assetId] : ""
    const cached = cardImageURLs.get(assetId)
    if (cached && cached.data === data) return cached.url
    if (cached) releaseCardImageURL(assetId)
    if (typeof data !== "string" || !data) return ""
    // Some non-browser runtimes lack these APIs. The embedded image still works.
    if (typeof atob !== "function" || typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof URL.revokeObjectURL !== "function") return data
    const match = data.length <= 4000000 && /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data)
    if (!match) return data
    try {
        const decoded = atob(match[2])
        const bytes = new Uint8Array(decoded.length)
        for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index)
        const url = URL.createObjectURL(new Blob([bytes], {type: match[1]}))
        cardImageURLs.set(assetId, {data, url})
        return url
    } catch {
        return data
    }
}

function pruneCardImageURLs() {
    for (const [assetId, cached] of cardImageURLs) {
        if (!Object.hasOwn(assets, assetId) || assets[assetId] !== cached.data) releaseCardImageURL(assetId)
    }
}

// Resolve optional site images separately from user-uploaded, saved assets.
const cardFileImageExtensions = ["jpg", "png", "webp", "jpeg"]
const cardFileImages = new Map()
const cardFileImageQueue = []
let cardFileImageActive = 0
const cardFileImageRefresh = new Set()
let cardFileImageRefreshTimer = null

function loadCardImageSource(source) {
    if (!source || typeof Image !== "function") return Promise.resolve(null)
    return new Promise(resolve => {
        const image = new Image()
        const finish = loaded => {
            clearTimeout(timeout)
            image.onload = image.onerror = null
            resolve(loaded ? image : null)
        }
        const timeout = setTimeout(() => finish(false), 5000)
        image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0)
        image.onerror = () => finish(false)
        image.decoding = "async"
        image.src = source
    })
}

function refreshCardFileImages(key) {
    cardFileImageRefresh.add(key)
    if (cardFileImageRefreshTimer !== null) return
    cardFileImageRefreshTimer = setTimeout(() => {
        cardFileImageRefreshTimer = null
        for (const id of cardFileImageRefresh) {
            const entry = cardFileImages.get(id)
            if (!entry || entry.status === "pending") continue
            for (const host of document.querySelectorAll(`[data-card-file-pending="${id}"]`)) {
                const template = host.querySelector("template")
                if (!template) continue
                if (entry.source) {
                    const content = template.content.cloneNode(true)
                    content.querySelector("img").src = entry.source
                    host.closest(".card")?.classList.remove("text-card")
                    host.replaceWith(content)
                } else {
                    template.remove()
                    if (host.classList.contains("mini-card")) host.removeAttribute("data-card-file-pending")
                    else host.replaceWith(...host.childNodes)
                }
            }
        }
        cardFileImageRefresh.clear()
    }, 0)
}

function runCardFileImageQueue() {
    while (cardFileImageActive < 4 && cardFileImageQueue.length) {
        const entry = cardFileImageQueue.shift()
        cardFileImageActive++
        ;(async () => {
            try {
                for (const extension of cardFileImageExtensions) {
                    const source = new URL(`figs/${encodeURIComponent(entry.key)}.${extension}`, appRootURL()).href
                    if (await loadCardImageSource(source)) {entry.source = source; break}
                }
            } catch { /* Missing or unavailable site images keep the text face. */ }
            finally {
                entry.status = entry.source ? "ready" : "missing"
                entry.resolve(entry.source)
                refreshCardFileImages(entry.key)
                cardFileImageActive--
                runCardFileImageQueue()
            }
        })()
    }
}

function cardFileImage(item) {
    const key = item?.sourceCardKey
    if (isColorDefinition(item) || typeof key !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(key)) return null
    let entry = cardFileImages.get(key)
    if (!entry) {
        entry = {key, source: "", status: "pending"}
        entry.promise = new Promise(resolve => {entry.resolve = resolve})
        cardFileImages.set(key, entry)
        cardFileImageQueue.push(entry)
        runCardFileImageQueue()
    }
    return entry
}

function cardImageURL(item) {
    const uploaded = item?.asset ? cachedCardImageURL(item.asset) : ""
    return uploaded || cardFileImage(item)?.source || ""
}

async function resolveCardImageURL(item) {
    const uploaded = item?.asset ? cachedCardImageURL(item.asset) : ""
    if (uploaded) return uploaded
    return (await cardFileImage(item)?.promise) || ""
}

function cardImageContentHTML(item, fallback, imageHTML, pendingClass = "pending-card-image", pendingFallback = fallback) {
    const source = cardImageURL(item)
    if (source) return imageHTML(source)
    const entry = cardFileImage(item)
    if (!entry || entry.status !== "pending") return fallback
    return `<span class="${pendingClass}" data-card-file-pending="${entry.key}">${pendingFallback}<template>${imageHTML("")}</template></span>`
}

function cardFaceHTML(item, options = {}) {
    const fallback = textCardFaceHTML(item, options.textClass || "card-body", options.powerOverride ?? undefined)
    return cardImageContentHTML(item, fallback, source => liverImageFaceHTML(item,
        `<img ${source ? `src="${escapeHTML(source)}"` : ""} alt="${escapeHTML(item.name)}" draggable="false" loading="${options.loading === "eager" ? "eager" : "lazy"}" decoding="async">`, options.powerOverride))
}

// CARD_IMAGE_CACHE_END
function cardHTML(id, options = {}) {
    const card = state.cards[id]
    const item = displayCardDefinition(id)
    const place = options.location || where(id)
    const hidden = options.forceHidden || (!options.reveal && !visible(id, place))
    const color = colorForCard(id)
    const rotated = card.rotated && !options.preview && place?.zone !== "hand"
    const classes = ["card", !color && textCardType(item) === "channel" ? "card-channel" : "", color ? "color-card" : "", !color && !hidden && !cardImageURL(item) ? "text-card" : "", color && !hidden ? `color-${color.toLowerCase()}` : "", hidden ? "face-down" : "", rotated ? "rotated" : "", ui.selection.has(id) && !options.preview ? "selected" : ""].filter(Boolean).join(" ")
    const title = hidden ? color ? "裏向きのカラーカード" : "裏向きのカード" : item.name
    let content = hidden ? `<span class="back-mark">7</span>` : color ? "" : cardFaceHTML(item, {powerOverride: card.powerOverride, loading: options.preview ? "eager" : "lazy"})
    if (color && !hidden) content = `<span class="color-face"><small>COLOR</small><strong>${color}</strong><span>${escapeHTML(colorNames[color])}</span></span>`
    if (!options.preview) {
        if (card.counter) content += `<span class="counter-badge">${card.counter}</span>`
        if (rotated && place?.zone !== "field") content += `<span class="rotated-label">横</span>`
        if (card.note) content += `<span class="note-badge"></span>`
    }
    if (options.preview) return `<div class="${classes}">${content}</div>`
    const doubleClickHint = ["deck", "discard"].includes(place?.zone) && !options.reveal ? "ダブルクリックで一覧を表示" : color && place?.zone === "colorline" ? "ダブルクリック・右クリックで表裏を反転" : "ダブルクリックで内容を確認"
    return `<button class="${classes}" draggable="${place?.zone !== "channel"}" data-card-id="${id}" aria-label="${escapeHTML(title)}" aria-pressed="${ui.selection.has(id)}" title="${escapeHTML(title)}${doubleClickHint ? `。${doubleClickHint}` : ""}">${content}</button>`
}
function zoneHTML(player, zone) {
    const ids = state.locations[player][zone.id]
    const displayed = zone.mode === "pile" ? ids.slice(0, 1) : ids
    const names = {deck: "DECK", field: "FIELD", set: "SET AREA", channel: "CHANNEL", stage: "STAGE AREA", discard: "LOG", colorline: "COLOR LINE", hand: "HAND"}
    const isNiji = zone.id.startsWith("niji_")
    const singleSlot = ["set", "channel", "stage"].includes(zone.id)
    const showCount = !singleSlot && !isNiji && !["field", "colorline"].includes(zone.id)
    const location = {player, zone: zone.id}
    let content = zone.id === "colorline" ? "" : displayed.map(id => cardHTML(id, {location})).join("")
    if (zone.id === "colorline") content = Array.from({length: Math.max(7, displayed.length)}, (_, index) => `<div class="colorline-slot"><span class="slot-number">${index + 1}</span>${displayed[index] ? cardHTML(displayed[index], {location}) : `<span class="slot-placeholder" aria-hidden="true"></span>`}</div>`).join("")
    if (isNiji && !displayed.length) content = `<span class="zone-empty niji-letter" aria-hidden="true">${escapeHTML(zone.id.slice(-1).toUpperCase())}</span>`
    let underButton = ""
    if (["channel", "stage"].includes(zone.id)) {
        const underZone = `${zone.id}_under`, under = state.locations[player][underZone] || []
        if (under.length) content = `<div class="channel-card-stack${zone.id === "stage" ? " stage-card-stack" : ""}">${Array.from({length: Math.min(3, under.length)}, (_, index) => `<span class="channel-stack-layer" style="--stack-offset:${(index + 1) * 3}px" aria-hidden="true"></span>`).join("")}<div class="channel-stack-front">${content}</div></div>`
        underButton = `<button class="channel-under-count" data-action="inspect" data-player="${player}" data-zone="${underZone}" data-drop-player="${player}" data-drop-zone="${underZone}" title="ここへドラッグして下に重ねる・クリックで一覧" aria-label="${escapeHTML(zone.label)}の下の${under.length}枚を確認">下 ${under.length}枚</button>`
    }
    const dropTarget = `data-drop-player="${player}" data-drop-zone="${zone.id}"`
    const zoneAction = ["deck", "discard"].includes(zone.id) ? `<button class="mobile-only" data-action="inspect" data-player="${player}" data-zone="${zone.id}" aria-label="${escapeHTML(zone.label)}の一覧">一覧</button>` : ["set", "stage", "field", "hand", "colorline"].includes(zone.id) ? "" : zone.id === "channel" ? `<button data-action="deck-editor" data-player="${player}" aria-label="チャンネルを設定">設定</button>` : `<button data-action="inspect" data-player="${player}" data-zone="${zone.id}" aria-label="${escapeHTML(zone.label)}の一覧">一覧</button>`
    const listHint = ["deck", "discard"].includes(zone.id) ? ` title="ダブルクリックで一覧を表示"` : ""
    return `<section class="zone zone-${zone.id} ${zone.mode === "hand" ? "hand-zone" : ""}" aria-label="${escapeHTML(zone.label)}"${listHint} ${dropTarget}><div class="zone-head"><span class="zone-title">${names[zone.id] ? `<span class="zone-en">${names[zone.id]}</span>` : ""}<span class="zone-jp">${escapeHTML(zone.label)}</span>${showCount ? `<span class="zone-count" aria-label="${ids.length}枚">${ids.length}</span>` : ""}</span>${zoneAction}</div><div class="zone-cards ${zone.mode === "pile" ? "pile" : ""}">${content}</div>${underButton}</section>`
}
function boardCountersHTML(player) {
    const data = state.players[player]
    const meters = data.meters.map((meter, index) => {
        const label = meter.label.replace(/^カウンター\s*([AB])$/, "$1")
        const name = `${data.name}の${meter.label}`
        return `<div class="meter"><span title="${escapeHTML(meter.label)}">${escapeHTML(label)}</span><button data-action="meter" data-player="${player}" data-index="${index}" data-delta="1" aria-label="${escapeHTML(name)}を増やす">＋</button><output aria-label="${escapeHTML(name)}">${meter.value}</output><button data-action="meter" data-player="${player}" data-index="${index}" data-delta="-1" aria-label="${escapeHTML(name)}を減らす">−</button></div>`
    }).join("")
    return `<div class="board-counters" role="group" aria-label="${escapeHTML(data.name)}のカウンター">${meters}</div>`
}
function playmatHTML(player) {
    const standard = new Set(defaultZones().map(zone => zone.id))
    const zone = id => zoneById(id) ? zoneHTML(player, zoneById(id)) : ""
    const extras = state.zones.filter(item => !standard.has(item.id))
    return `<div class="playmat-scroll"><div class="playmat">${["colorline", "field", "set", "channel", "stage"].map(zone).join("")}<div class="pile-rail">${zone("deck")}${zone("discard")}</div><div class="hand-niji-row">${nijiAreaHTML(player)}${zone("hand")}</div></div></div>${extras.length ? `<details class="extra-zones" open><summary>追加ゾーン <span>${extras.length}</span></summary><div class="zone-grid">${extras.map(item => zoneHTML(player, item)).join("")}</div></details>` : ""}`
}
function nijiAreaHTML(player) {
    const slots = nijiColors.map((color, index) => {
        const zone = `niji_${color.toLowerCase()}`
        const cards = state.locations[player][zone].map(id => cardHTML(id, {location: {player, zone}})).join("")
        return `<div class="niji-slot niji-slot-${color.toLowerCase()}" style="--niji-index:${index};--niji-layer:${index + 1}">${cards || `<span class="niji-letter" aria-hidden="true">${color}</span>`}</div>`
    }).join("")
    return `<section class="niji-area zone zone-niji" data-drop-player="${player}" data-drop-zone="niji" aria-label="${escapeHTML(state.players[player].name)}のにじエリア"><div class="niji-heading"><span>NIJI AREA</span><span>にじエリア</span></div><div class="niji-stack">${slots}</div></section>`
}
function opponentColorsHTML() {
    return `<section class="player-panel opponent-color-panel" data-player-panel="p2" aria-label="${escapeHTML(state.players.p2.name)}のカラーラインとにじエリア"><div class="opponent-colors-scroll"><div class="opponent-colors">${zoneHTML("p2", zoneById("colorline"))}${nijiAreaHTML("p2")}</div></div></section>`
}
function renderBoard() {
    byId("board").innerHTML = (!state.showOpponent ? opponentColorsHTML() : "") + [...visiblePlayerIds()].reverse().map(player => {
        const data = state.players[player]
        return `<div class="player-board-wrap" data-player-panel="${player}"><section class="player-panel ${player === state.active ? "active-player" : ""}" aria-label="${escapeHTML(data.name)}の盤面">${playmatHTML(player)}</section>${boardCountersHTML(player)}</div>`
    }).join("")
    byId("phaseStrip").innerHTML = phases.map((phase, index) => `<button class="phase-button ${state.phase === index ? "is-current" : ""}" data-action="phase" data-phase="${index}" aria-pressed="${state.phase === index}"><span>0${index + 1}</span>${phase}<small>フェイズ</small></button>`).join("")
}
// MOBILE_CONTROLS_START
const mobileViewport = globalThis.matchMedia?.("(max-width:800px), (max-width:999px) and (hover:none) and (pointer:coarse)")
const mobileUi = {panelOpen: false, multiple: false}
function mobileSelectionTools(allowMultiple = false) {
    const ids = selectedIds()
    const canPreview = ids.length === 1 && (modalKind === "zone" || where(ids[0])?.zone !== "deck")
    return `<div class="mobile-only mobile-selection-tools"><button data-action="preview-selected" data-mobile-preview ${canPreview ? "" : "disabled"}>内容を確認</button><button data-action="clear-selection" data-mobile-clear ${ids.length ? "" : "disabled"}>選択を解除</button>${allowMultiple ? `<button data-action="mobile-multiple" aria-pressed="${mobileUi.multiple}">複数選択：${mobileUi.multiple ? "オン" : "オフ"}</button>` : ""}</div>`
}
function syncMobileControls() {
    if (appPage === "deck") return
    const enabled = !!mobileViewport?.matches
    if (!enabled || replay.mode === "replay") mobileUi.panelOpen = false
    document.body.classList.toggle("mobile-panel-open", enabled && mobileUi.panelOpen)
    byId("sidePanel").dataset.mobileTab = ui.tab
    byId("mobilePanelTitle").textContent = {operation: "基本操作", selection: "選択したカード", effects: "効果", history: "履歴"}[ui.tab] || "操作"
    const count = selectedIds().length
    byId("mobileSelectionCount").textContent = `${count}枚${mobileUi.multiple ? " · 複数" : ""}`
    for (const button of byId("mobileNav").querySelectorAll("[data-tab]")) {
        button.disabled = replay.mode === "replay"
        button.setAttribute("aria-expanded", String(enabled && mobileUi.panelOpen && ui.tab === button.dataset.tab))
    }
    const id = selectedIds()[0]
    for (const button of document.querySelectorAll("[data-mobile-preview]")) button.disabled = count !== 1 || (modalKind !== "zone" && where(id)?.zone === "deck")
    for (const button of document.querySelectorAll("[data-mobile-clear]")) button.disabled = !count
}
function setMobilePanel(open, tab = ui.tab, restoreFocus = true) {
    if (appPage === "deck") return
    const hadPanel = mobileUi.panelOpen
    if (open && (!mobileViewport?.matches || replay.mode === "replay")) return
    if (open) {
        ui.tab = ["operation", "selection", "effects", "history"].includes(tab) ? tab : "operation"
        mobileUi.panelOpen = true
        renderSideHead()
        renderSideContent()
        byId("sidePanel").scrollTop = 0
        byId("sidePanel").querySelector('[data-action="mobile-close"]').focus({preventScroll: true})
    } else {
        mobileUi.panelOpen = false
        syncMobileControls()
        if (hadPanel && restoreFocus) byId("mobileNav").querySelector(`[data-tab="${ui.tab}"]`)?.focus({preventScroll: true})
    }
}
mobileViewport?.addEventListener("change", () => {
    if (appPage === "deck") return
    if (modalKind === "zone") renderZoneInspector()
    const focusedInside = byId("sidePanel").contains(document.activeElement)
    syncMobileControls()
    if (mobileViewport.matches && focusedInside) byId("mobileNav").querySelector('[data-tab="operation"]').focus({preventScroll: true})
})
// MOBILE_CONTROLS_END
// SIDE_PANEL_UI_START
function renderSideHead() {
    syncSelectionTab()
    byId("sideHead").innerHTML = `<h3>${state.showOpponent ? "操作するプレイヤー" : "一人回し"}</h3>${state.showOpponent ? `<div class="player-switch">${visiblePlayerIds().map(player => `<button class="${state.active === player ? "current" : ""}" data-action="active" data-player="${player}">${escapeHTML(state.players[player].name)}</button>`).join("")}</div>` : `<div>${escapeHTML(state.players.p1.name)}</div>`}${renderPlayerDeckControls()}`
    byId("sideTabs").innerHTML = [["operation", "基本操作"], ["selection", `選択 ${selectedIds().length}`], ["effects", "効果"], ["history", "履歴"]].map(([value, label]) => `<button class="${ui.tab === value ? "active" : ""}" data-action="tab" data-tab="${value}">${label}</button>`).join("")
}
function playerDeckCount(player, field) {
    return integer(ui.playerDeckCounts?.[player]?.[field] ?? ui[field], 1, 500)
}
function renderPlayerDeckControls() {
    const rows = [["draw", "drawCount", "枚引く"], ["peek", "peekCount", "上から確認"]].flatMap(([action, field, label]) => playerIds.map(player => {
        const id = `operation_${action}_${player}`, name = state.players[player].name
        return `<div class="control-row player-deck-control"><label for="${id}" title="${escapeHTML(name)}">${escapeHTML(name)}</label><input id="${id}" data-player-count="${field}" data-count-player="${player}" aria-label="${escapeHTML(name)}の${action === "draw" ? "引く" : "上から確認する"}枚数" type="number" min="1" max="500" value="${playerDeckCount(player, field)}"><button data-action="${action}" data-player="${player}" class="${action === "draw" ? "primary " : ""}grow">${label}</button></div>`
    })).join("")
    return `<section class="control-group player-deck-controls"><h3>山札と手札</h3>${rows}</section>`
}
function renderOperation() {
    const shuffles = playerIds.map(player => `<button data-action="shuffle" data-player="${player}" class="full">${escapeHTML(state.players[player].name)}の山札をシャッフル</button>`).join("")
    return `<section class="control-group turn-controls"><div class="turn-line"><span>ターン表示 <strong>${state.turn}</strong></span><button class="small" data-action="next-turn">次へ</button></div><div class="help-note">「次へ」では操作側を切り替えません。</div><div class="undo-row"><button data-action="undo" ${undoStack.length ? "" : "disabled"}>元に戻す</button><button data-action="redo" ${redoStack.length ? "" : "disabled"}>やり直す</button></div><button class="small full ghost" data-action="toggle-opponent" aria-pressed="${state.showOpponent}">${state.showOpponent ? "相手はカラーだけ表示" : "相手の全フィールドを表示"}</button></section>
        <section class="control-group board-controls"><h3>盤面操作</h3><button data-action="ready" class="full">自分のフィールドを全て縦向きにする</button>${shuffles}<button data-action="reset-colors" class="full">カラーカードの初期化</button><button data-action="shuffle-colors" class="full">カラーカードのシャッフル</button><button data-action="reset-board" class="full">初期盤面に戻す</button></section>
        ${state.showOpponent ? `<div class="control-row"><label><input id="bothHands" type="checkbox" ${ui.bothHands ? "checked" : ""}> 両方の手札を表示する</label></div>` : ""}`
}
function destinationOptions(value, player = ui.movePlayer, colorsOnly = false, rotatedField = false) {
    const zones = state.zones.filter(zone => zone.id !== "channel" && isZoneVisible(player, zone.id)
        && (zone.id === "colorline" || zone.id.startsWith("niji_")) === colorsOnly)
        .flatMap(zone => rotatedField && zone.id === "field" ? [zone, {...zone, id: "field-rotated", label: `${zone.label}（横向き）`}] : [zone])
    const selected = zones.some(zone => zone.id === value) ? value : (zones.find(zone => zone.id === "field") || zones[0])?.id
    return zones.map(zone => `<option value="${zone.id}" ${zone.id === selected ? "selected" : ""}>${escapeHTML(zone.label)}</option>`).join("")
}
function colorSelectionHTML(ids) {
    if (!ids.length || !ids.every(id => colorForCard(id))) return ""
    const owners = [...new Set(ids.map(id => state.cards[id].colorOwner || where(id).player))]
    const allOnLine = ids.every(id => where(id)?.zone === "colorline")
    const flipLabel = ids.every(id => state.cards[id].faceDown) ? "表にする" : ids.every(id => !state.cards[id].faceDown) ? "裏にする" : "表裏を反転"
    return `<section class="control-group color-controls"><h3>${owners.length === 1 && owners[0] === "p2" ? "相手の" : ""}カラーカード</h3><button class="full primary" data-action="flip">${flipLabel}</button><button class="full" data-action="color-to-niji">同じ色のにじエリアへ</button>${allOnLine ? "" : `<button class="full" data-action="color-to-line">裏向きでカラーラインへ</button>`}</section>`
}
function selectedPowerHTML(ids) {
    if (!ids.length || !ids.every(id => textCardType(definition(id)) === "liver" && !colorForCard(id))) return ""
    const powers = ids.map(id => displayCardDefinition(id).power ?? null)
    const same = powers.every(power => power === powers[0])
    const value = same && powers[0] !== null ? String(powers[0]) : ""
    return `<div class="selection-power-control"><label for="selectedPower">パワー</label><div class="control-row"><input id="selectedPower" aria-label="パワー" type="number" min="0" max="999999" step="1" value="${escapeHTML(value)}" placeholder="${same ? "未設定" : "複数の値"}"><button data-action="set-selected-power" class="grow">パワーを変更</button></div><button data-action="reset-selected-power" class="small full">元のパワーに戻す</button></div>`
}
function selectedDeckControls(ids) {
    const players = [...new Set(ids.map(id => where(id).player))]
    const operations = [["draw", "drawCount", "ドローする枚数", "枚ドロー"], ["peek", "peekCount", "上から確認する枚数", "枚確認"], ["discard", "discardCount", "上からログへ送る枚数", "枚ログへ"]]
    return players.map(player => `<section class="control-group"><h3>${players.length > 1 ? `${escapeHTML(state.players[player].name)}の` : ""}山札の操作</h3>${operations.map(([operation, key, label, button]) => `<div class="control-row deck-operation-row">${operation === "draw" ? "" : "<span>上から</span>"}<input id="selectedDeck_${player}_${operation}" data-deck-count="${key}" aria-label="${label}" type="number" min="1" max="500" value="${ui[key]}"><button data-action="selected-deck-${operation}" data-player="${player}" class="${operation === "draw" ? "primary " : ""}grow">${button}</button></div>`).join("")}
        <div class="control-row"><button data-action="selected-deck-shuffle" data-player="${player}" class="grow">シャッフル</button></div></section>`).join("")
}
function renderSelection() {
    const ids = selectedIds()
    if (!ids.length) return `<div class="empty-help">カードをクリックすると、移動・表裏・向き・カウンター・メモを操作できます。</div><p class="help-note">ダブルクリックで、カラーラインのカラーカードは表裏を反転し、山札以外のカードは内容を確認できます。</p>`
    const id = ids[0]
    const item = definition(id)
    const card = state.cards[id]
    const place = where(id)
    const revealSelection = place?.player === state.active && place.zone !== "deck" && (place.zone === "set" || !!colorForCard(id))
    const selectionCard = cardHTML(id, {preview: true, reveal: revealSelection, location: place})
    const title = ids.length === 1 ? visible(id, place) || revealSelection ? item.name : "裏向きのカード" : `${ids.length}枚を選択中`
    if (ids.every(id => where(id)?.zone === "deck")) return `<div class="selected-preview">${selectionCard}<div class="selection-title">山札<br><span class="tag">${state.locations[place.player].deck.length}枚</span></div></div>${selectedDeckControls(ids)}`
    if (ids.every(id => where(id)?.zone === "channel")) return `<div class="selected-preview">${selectionCard}<div class="selection-title">${escapeHTML(title)}</div></div><div class="control-group"><button class="full primary" data-action="deck-editor" data-player="${where(id).player}">チャンネルを設定</button>${state.locations[place.player].channel_under.length ? `<button class="full" data-action="inspect" data-player="${place.player}" data-zone="channel_under">下の${state.locations[place.player].channel_under.length}枚を確認</button>` : ""}</div>`
    if (ids.every(id => colorForCard(id))) return `<div class="selected-preview">${selectionCard}<div class="selection-title">${escapeHTML(title)}<br><span class="tag">${ids.length}枚を選択</span></div></div>${colorSelectionHTML(ids)}<div class="control-group"><h3>そのほかの操作</h3><div class="choice-grid"><button data-action="rotate">向きを変更</button></div><p class="help-note">ドラッグでもカラーラインとにじエリアの間を移動できます。</p></div>`
    if (!visiblePlayerIds().includes(ui.movePlayer)) ui.movePlayer = "p1"
    if (!zoneById(ui.moveZone) || ui.moveZone === "channel" || ui.moveZone === "colorline" || ui.moveZone.startsWith("niji_")) ui.moveZone = "field"
    return `<div class="selected-preview">${selectionCard}<div class="selection-title">${escapeHTML(title)}<br><span class="tag">${ids.length === 1 ? "1枚を選択" : "まとめて操作"}</span></div></div>${colorSelectionHTML(ids)}<div class="control-group"><h3>状態を変更</h3><div class="choice-grid">${ids.some(id => where(id)?.zone !== "hand") ? `<button data-action="rotate">向きを変更</button>` : ""}<button data-action="flip">表・裏を反転</button></div><div class="control-row"><button data-action="card-counter" data-delta="-1">−1</button><span class="grow" style="text-align:center">${ids.length === 1 ? `カウンター ${card.counter}` : "カウンター"}</span><button data-action="card-counter" data-delta="1">＋1</button></div><button data-action="reset-counter" class="small full" style="margin-top:6px">カウンターを0にする</button>${selectedPowerHTML(ids)}</div>${ids.every(id => ["discard", ...Object.keys(underCardParents)].includes(where(id)?.zone)) && ids.every(id => where(id).zone === place.zone) ? pileMoveControls(place.zone) : `<div class="control-group"><h3>移動先</h3><select id="movePlayer" class="full">${visiblePlayerIds().map(player => `<option value="${player}" ${player === ui.movePlayer ? "selected" : ""}>${escapeHTML(state.players[player].name)}</option>`).join("")}</select><div class="control-row"><select id="moveZone" class="grow">${destinationOptions(ui.moveZone)}</select></div><div class="control-row"><select id="movePosition" class="grow"><option value="last" ${ui.position === "last" ? "selected" : ""}>下・末尾へ</option><option value="first" ${ui.position === "first" ? "selected" : ""}>上・先頭へ</option></select><button data-action="move-selected" class="primary">移動</button></div></div>`}${ids.length === 1 ? `<div class="control-group"><h3>このカードの一時メモ</h3><textarea id="cardNote" maxlength="2000" placeholder="効果や一時的な状態を記録">${escapeHTML(card.note)}</textarea><button class="small full" style="margin-top:5px" data-action="save-note">メモを反映</button></div>` : ""}`
}
function selectedEffectVisible(id) {
    const place = where(id)
    if (!place) return false
    const inspecting = byId("modal").open && ((modalKind === "zone" && inspectContext?.player === place.player && inspectContext?.zone === place.zone && inspectorIds().includes(id)) || (modalKind === "preview" && previewCardId === id))
    if (place.zone === "deck") return inspecting
    return inspecting || visible(id, place) || (place.player === state.active && (place.zone === "set" || !!colorForCard(id)))
}
function renderEffects() {
    const ids = selectedIds()
    if (!ids.length) return '<div class="empty-help">カードを選択すると、効果を表示します。</div>'
    return ids.map(id => {
        if (!selectedEffectVisible(id)) return '<section class="selected-effect"><h3>裏向きのカード</h3></section>'
        const item = definition(id)
        return `<section class="selected-effect"><h3>${escapeHTML(item.name)}</h3>${cardTagsHTML(item)}<p class="selected-effect-text">${escapeHTML(item.text || "効果は未登録です。")}</p></section>`
    }).join("")
}
function historyHTML() {
    return `<div class="history-toolbar"><button class="small full" data-action="clear-history" ${state.log.length ? "" : "disabled"}>履歴を初期化</button></div>${state.log.length ? [...state.log].reverse().map(item => `<div class="log-item"><time>${escapeHTML(new Date(item.time).toLocaleTimeString())}</time>${escapeHTML(item.label)}</div>`).join("") : `<div class="empty-help">履歴はありません。</div>`}`
}
function renderSideContent() {
    if (ui.tab === "operation") byId("sideContent").innerHTML = renderOperation()
    else if (ui.tab === "selection") byId("sideContent").innerHTML = mobileSelectionTools(true) + renderSelection()
    else if (ui.tab === "effects") byId("sideContent").innerHTML = renderEffects()
    else byId("sideContent").innerHTML = historyHTML()
    syncMobileControls()
}

// SIDE_PANEL_UI_END
function refreshSelectionUI() {
    for (const element of document.querySelectorAll("[data-card-id]")) {
        const selected = ui.selection.has(element.dataset.cardId)
        element.classList.toggle("selected", selected)
        element.setAttribute("aria-pressed", String(selected))
    }
    renderSideHead()
    renderSideContent()
    if (byId("inspectSelectedCount")) byId("inspectSelectedCount").textContent = `${selectedIds().length}枚選択`
}
function render() {
    if (typeof renderLocalDeckEntry === "function" && renderLocalDeckEntry()) return
    if (appPage === "deck") {pruneCardImageURLs(); renderDeckPage(); return}
    pruneCardImageURLs()
    normalizePlayerView()
    ui.selection = new Set(selectedIds())
    if (!zoneById(ui.moveZone)) ui.moveZone = "hand"
    renderBoard()
    renderSideHead()
    renderSideContent()
    if (byId("modal").open && modalKind === "zone") renderZoneInspector()
    renderReplayControls()
    const replayMode = replay.mode === "replay"
    document.body?.classList.toggle("replay-mode", replayMode)
    for (const id of ["board", "phaseStrip", "sidePanel"]) if (byId(id)) byId(id).inert = replayMode
    for (const button of document.querySelectorAll(".header-actions button")) button.disabled = replayMode && !["save", "help"].includes(button.dataset.action)
}
function openModal(title, html, kind, show = true) {
    if (mobileUi.panelOpen) setMobilePanel(false, ui.tab, false)
    if (kind !== "preview") previewReturnContext = null
    byId("modalTitle").textContent = title
    if (html !== null) byId("modalContent").innerHTML = html
    const back = byId("modalBack")
    back.hidden = kind !== "preview" || !previewReturnContext
    if (!back.hidden) back.textContent = previewReturnContext.limit === null ? "一覧に戻る" : "上から確認に戻る"
    modalKind = kind
    if (show && !byId("modal").open) byId("modal").showModal()
}
function closeModal(recordInspection = true) {
    if (appPage === "deck" && deckManagerPendingLeave) {finishDeckManagerLeave(false); return}
    if (modalKind === "deck-export") clearDeckExportPreview()
    byId("modal").close()
    modalKind = ""
    inspectContext = null
    previewCardId = null
    previewReturnContext = null
    replay.cutInEditor = null
    if (appPage === "deck") renderDeckPage(); else if (recordInspection) captureReplayFrame("山札の確認を終了")
}
function preview(id) {
    if (!Object.hasOwn(state.cards, id)) return
    previewReturnContext = modalKind === "zone" ? inspectContext : null
    previewCardId = id
    const item = definition(id)
    const card = state.cards[id]
    const sourceZone = previewReturnContext?.zone === "stage_under" && where(id)?.zone === "stage" && where(id)?.player === previewReturnContext.player ? "stage_under" : where(id)?.zone
    openModal("カードの内容を確認", `<div class="big-preview">${cardHTML(id, {reveal: true, preview: true})}<div><h2>${escapeHTML(item.name)}</h2>${cardTagsHTML(item)}${cardRestrictionHTML(item)}<p class="description">${escapeHTML(item.text || "カードの説明は未登録です。")}</p>${card.note ? `<h3 style="margin-top:20px">このカードの一時メモ</h3><p class="description">${escapeHTML(card.note)}</p>` : ""}${["deck", "discard", ...Object.keys(underCardParents)].includes(sourceZone) ? `<div style="margin-top:20px">${pileMoveControls(sourceZone, id)}</div>` : ""}</div></div>`, "preview")
    captureReplayFrame(where(id)?.zone === "deck" ? `${state.players[where(id).player].name}の山札のカードを確認` : "山札の確認を終了")
}
function returnToInspector() {
    if (modalKind !== "preview" || !previewReturnContext || inspectContext !== previewReturnContext) return false
    const {player, zone, limit} = inspectContext
    previewReturnContext = null
    previewCardId = null
    modalKind = "zone"
    byId("modalBack").hidden = true
    renderZoneInspector()
    if (zone === "deck") captureReplayFrame(`${state.players[player].name}の山札の${limit === null ? "一覧" : "上から確認"}に戻る`)
    return true
}
// ZONE_INSPECTOR_UI_START
const inspectorPageSize = 24
let inspectorRenderCache = null
function currentInspectorPageSize() {
    return inspectContext?.zone === "deck" && !mobileViewport?.matches ? 50 : inspectorPageSize
}

function inspectZone(player, zone, limit = null) {
    const snapshot = limit === null ? null : state.locations[player][zone].slice(0, limit)
    inspectContext = {player, zone, limit, snapshot, originalCount: snapshot === null ? 0 : snapshot.length, page: 0}
    ui.selection.clear()
    openModal("ゾーンの内容を確認", null, "zone", false)
    renderZoneInspector()
    if (!byId("modal").open) byId("modal").showModal()
    refreshSelectionUI()
    captureReplayFrame(zone === "deck" ? `${state.players[player].name}の山札を${limit === null ? "すべて確認" : `上から${snapshot.length}枚確認`}` : "山札の確認を終了")
}
function pileMoveControls(sourceZone, sourceCard = "") {
    const destinations = [["hand", "手札"], ["field", "フィールド"], ["field-rotated", "フィールド（横）"], ["set", "セット"], ["stage", "ステージ"], ...(sourceZone === "discard" ? [] : [["discard", "ログ"]]), ...Object.keys(underCardParents).filter(zone => zone !== sourceZone).map(zone => [zone, zoneById(zone).label])]
    const value = destinations.some(([id]) => id === ui.pileMoveZone) ? ui.pileMoveZone : "field"
    return `<section class="control-group deck-move-controls pile-move-controls" data-source-zone="${sourceZone}"${sourceCard ? ` data-source-card="${sourceCard}"` : ""}><h3>移動先</h3><div class="control-row"><select data-pile-side aria-label="移動先のプレイヤー"><option value="self" ${ui.pileMoveSide === "self" ? "selected" : ""}>自分</option><option value="opponent" ${ui.pileMoveSide === "opponent" ? "selected" : ""}>相手</option></select><span class="pile-move-particle">の</span><select data-pile-destination class="grow" aria-label="移動先">${destinations.map(([id, label]) => `<option value="${id}" ${id === value ? "selected" : ""}>${label}</option>`).join("")}</select><button data-action="pile-move" class="primary">移動</button></div><div class="control-row pile-deck-shortcuts"><button data-action="pile-move" data-pile-position="last">山札の下へ</button>${sourceZone === "deck" ? "" : '<button data-action="pile-move" data-pile-position="first">山札の上へ</button>'}</div></section>`
}
function deckMoveControls(sourceCard = "") {return pileMoveControls("deck", sourceCard)}
function inspectorIds() {
    if (!inspectContext || !zoneById(inspectContext.zone)) return []
    const all = state.locations[inspectContext.player][inspectContext.zone]
    if (inspectContext.limit === null) return inspectContext.zone === "stage_under" ? [...state.locations[inspectContext.player].stage, ...all] : all
    const observed = new Set(inspectContext.snapshot)
    return all.filter(id => observed.has(id))
}
function visibleInspectorIds(ids = inspectorIds()) {
    if (!inspectContext) return []
    const pages = Math.max(1, Math.ceil(ids.length / currentInspectorPageSize()))
    inspectContext.page = integer(inspectContext.page, 0, pages - 1, 0)
    const start = inspectContext.page * currentInspectorPageSize()
    return ids.slice(start, start + currentInspectorPageSize())
}
function refreshInspectorSelection() {
    const content = byId("modalContent")
    for (const element of content.querySelectorAll("[data-card-id]")) {
        const selected = ui.selection.has(element.dataset.cardId)
        element.classList.toggle("selected", selected)
        element.setAttribute("aria-pressed", String(selected))
    }
    const count = selectedIds().length
    if (byId("inspectSelectedCount")) byId("inspectSelectedCount").textContent = `${count}枚選択`
    for (const button of content.querySelectorAll("[data-mobile-preview]")) button.disabled = count !== 1
    for (const button of content.querySelectorAll("[data-mobile-clear]")) button.disabled = !count
}
function renderZoneInspector() {
    if (!inspectContext || !zoneById(inspectContext.zone)) return closeModal()
    const {player, zone, limit} = inspectContext
    const all = state.locations[player][zone]
    const ids = inspectorIds()
    const visible = visibleInspectorIds(ids)
    const start = inspectContext.page * currentInspectorPageSize()
    const pages = Math.max(1, Math.ceil(ids.length / currentInspectorPageSize()))
    const content = byId("modalContent")
    const parentIds = zone === "stage_under" ? state.locations[player].stage : []
    const locations = new Map(visible.map(id => [id, {player, zone: parentIds.includes(id) ? "stage" : zone}]))
    const key = JSON.stringify([player, zone, limit, inspectContext.page, inspectContext.originalCount, all.length, ids.length,
        parentIds.length, currentInspectorPageSize(), state.players[player].name, ui.pileMoveZone, ui.pileMoveSide, ui.moveZone,
        visible.map(id => [id, state.cards[id], definition(id), locations.get(id).zone, cardImageURL(definition(id))])])
    if (inspectorRenderCache?.context === inspectContext && inspectorRenderCache.key === key && content.querySelector(".zone-inspect-grid")) {
        refreshInspectorSelection()
        return
    }
    const moves = ["deck", "discard", ...Object.keys(underCardParents)].includes(zone) ? pileMoveControls(zone) : `<select id="inspectDestination">${destinationOptions(ui.moveZone, player, zone === "colorline" || (ids.length > 0 && ids.every(id => colorForCard(id))))}</select><button data-action="inspect-move" data-position="last" class="primary">同じプレイヤーの移動先へ</button><button data-action="inspect-bottom">山札の下へ</button><button data-action="inspect-top">山札の上へ</button>`
    const summary = zone === "stage_under" ? `ステージ${state.locations[player].stage.length}枚・下${all.length}枚` : limit === null ? `全${all.length}枚` : `確認した${inspectContext.originalCount}枚のうち残り${ids.length}枚（ゾーン内${all.length}枚）`
    const range = ids.length ? `${start + 1}〜${start + visible.length}枚目を表示` : ""
    const rows = visible.map((id, index) => {
        const location = locations.get(id), stageParent = zone === "stage_under" && location.zone === "stage"
        const position = stageParent ? "ステージ" : start + index + 1 - (zone === "stage_under" && limit === null ? state.locations[player].stage.length : 0)
        return `<div class="inspect-item"><span class="position-label">${position}</span>${cardHTML(id, {reveal: true, location})}<div class="inspect-name">${escapeHTML(definition(id).name)}</div>${Object.hasOwn(underCardParents, zone) ? `<button class="small" data-action="under-card-remove" data-source-zone="${zone}" data-source-card="${id}">ログへ</button>` : ""}</div>`
    }).join("")
    const deckDrop = zone === "deck" && limit === null ? ` data-drop-player="${player}" data-drop-zone="deck" data-inspector-drop="true"` : ""
    const deckOrder = zone === "deck" && limit === null ? `<div class="deck-order-controls"><label>山札内の位置（上から）<input id="inspectDeckPosition" type="number" min="1" max="${all.length}" value="1"></label><button data-action="inspect-reorder" class="small" ${all.length ? "" : "disabled"}>選択カードを移動</button></div>` : ""
    byId("modalTitle").textContent = `${state.players[player].name} / ${zoneById(zone).label}`
    content.innerHTML = `<div class="modal-toolbar"><span>${summary}</span><button class="small" data-action="inspect-select-all" ${visible.length ? "" : "disabled"}>表示中をすべて選択</button>${limit !== null ? `<button class="small" data-action="inspect-show-all">すべて見る</button>` : ""}</div>${mobileSelectionTools()}${zone === "colorline" ? `<p class="help-note">カラーカードはダブルクリックで表裏を反転します（この一覧では表面を表示します）。</p>` : ""}<div class="zone-inspect-grid"${deckDrop}>${rows || `<p class="muted">カードがありません。</p>`}</div><div class="zone-inspect-pagination"><span class="zone-inspect-range">${range}</span><button class="small" data-action="inspect-page-prev" ${inspectContext.page === 0 ? "disabled" : ""}>前へ</button><span>${inspectContext.page + 1} / ${pages}</span><button class="small" data-action="inspect-page-next" ${inspectContext.page + 1 >= pages ? "disabled" : ""}>次へ</button></div>${deckOrder}<div class="inspect-actions"><span id="inspectSelectedCount">${selectedIds().length}枚選択</span>${moves}</div>`
    inspectorRenderCache = {context: inspectContext, key}
}
function handleInspectorAction(action, button) {
    if (!["inspect-page-prev", "inspect-page-next"].includes(action)) return false
    if (!inspectContext || modalKind !== "zone" || button?.disabled) return true
    visibleInspectorIds()
    inspectContext.page += action === "inspect-page-next" ? 1 : -1
    renderZoneInspector()
    return true
}

// ZONE_INSPECTOR_UI_END
function miniature(item) {
    const classes = `mini-card${textCardType(item) === "channel" ? " mini-card-channel" : ""}`
    return cardImageContentHTML(item, `<span class="${classes}">◇</span>`, source => `<img class="${classes}" ${source ? `src="${escapeHTML(source)}"` : ""} alt="" draggable="false" loading="lazy" decoding="async">`, classes, "◇")
}
// CATALOG_UI_START
const catalogUi = {query: "", cardType: "", page: 0, editing: ""}
const catalogPageSize = 12
function userCatalogEntries() {
    const standardIds = new Set((bundledDefinitionsCache || []).map(item => item.sourceCardKey))
    return Object.entries(state.catalog).filter(([, item]) => !isColorDefinition(item) && !standardIds.has(item.sourceCardKey))
}
function filteredCatalogEntries(registered = userCatalogEntries()) {
    const normalize = value => String(value).normalize("NFKC").toLocaleLowerCase("ja")
    const terms = normalize(catalogUi.query).trim().split(/\s+/).filter(Boolean)
    return registered.filter(([, item]) => (!catalogUi.cardType || textCardType(item) === catalogUi.cardType)
        && terms.every(term => normalize(`${item.name} ${item.sourceCardKey || ""} ${cardTags(item).map(tag => `#${tag}`).join(" ")} ${item.text || ""}`).includes(term)))
}
function catalogResultsHTML() {
    const registered = userCatalogEntries()
    const entries = filteredCatalogEntries(registered)
    const pages = Math.max(1, Math.ceil(entries.length / catalogPageSize))
    catalogUi.page = integer(catalogUi.page, 0, pages - 1, 0)
    const start = catalogUi.page * catalogPageSize
    const visible = entries.slice(start, start + catalogPageSize)
    if (!visible.some(([id]) => id === catalogUi.editing)) catalogUi.editing = ""
    const usedDefinitions = new Set(Object.values(state.cards).map(card => card.definition))
    for (const player of playerIds) {
        for (const entry of state.decklists[player]) usedDefinitions.add(entry.definition)
        if (state.channelDefinitions[player]) usedDefinitions.add(state.channelDefinitions[player])
    }
    const rows = visible.map(([id, item]) => {
        const editing = catalogUi.editing === id
        const excerpt = Array.from(String(item.text || "").replace(/\s+/g, " ")).slice(0, 90).join("")
        return `<article class="catalog-entry"><div class="catalog-summary-row">${miniature(item)}<div class="catalog-card-info"><strong>${escapeHTML(item.name)}</strong><div class="catalog-card-summary">${escapeHTML(libraryCardSummary(item))}</div>${excerpt ? `<p class="catalog-effect-excerpt">${escapeHTML(excerpt)}</p>` : ""}</div><div class="catalog-row-actions"><button class="small" data-action="catalog-edit" data-definition="${id}" aria-expanded="${editing}">${editing ? "編集を閉じる" : "編集"}</button><button class="small" data-action="delete-definition" data-definition="${id}" ${usedDefinitions.has(id) || savedDeckUsesDefinition(id) || deckManagerUsesDefinition(id) ? "disabled" : ""}>削除</button></div></div>${editing ? `<div class="catalog-editor"><label>カード名<input type="text" maxlength="200" value="${escapeHTML(item.name)}" data-catalog-name="${id}" aria-label="カード名"></label><label>ID（任意）<input type="text" maxlength="100" value="${escapeHTML(item.sourceCardKey || "")}" data-catalog-id="${id}" aria-label="カードID" autocomplete="off"></label>${cardDetailFields(item, id)}<label>効果・説明<textarea maxlength="10000" data-catalog-text="${id}" aria-label="効果・説明" rows="5">${escapeHTML(item.text || "")}</textarea></label><p class="help-note">入力欄を離れると反映します。</p></div>` : ""}</article>`
    }).join("")
    const total = registered.length
    return `<div class="catalog-summary" role="status">登録済み ${total}種類${entries.length ? ` · ${entries.length}件中 ${start + 1}〜${Math.min(start + catalogPageSize, entries.length)}件` : " · 該当するカードはありません"}</div><div class="catalog-list">${rows || `<p class="muted">${total ? "検索条件を変えてください。" : "画像または文字カードを追加してください。"}</p>`}</div><div class="catalog-pagination"><button class="small" data-action="catalog-page" data-delta="-1" ${catalogUi.page === 0 ? "disabled" : ""}>前へ</button><span>${catalogUi.page + 1} / ${pages}</span><button class="small" data-action="catalog-page" data-delta="1" ${catalogUi.page + 1 >= pages ? "disabled" : ""}>次へ</button></div>`
}
function renderCatalogResults() {
    const results = byId("catalogResults")
    if (results) results.innerHTML = catalogResultsHTML()
}
function showCatalog() {
    const types = Object.entries(textCardTypes).map(([value, label]) => `<option value="${value}" ${catalogUi.cardType === value ? "selected" : ""}>${label}</option>`).join("")
    openModal("カード登録", `<div class="modal-toolbar"><button data-action="pick-images">カード画像を複数追加</button><span class="muted">PNG / JPEG / WebP · 1ファイル10MBまで</span></div><section class="catalog-new-card"><h3>画像なしの文字カードを追加</h3><div class="control-row"><input id="newCardName" type="text" maxlength="200" placeholder="カード名" class="grow"><button data-action="add-text-card">追加</button></div><div class="control-row"><label class="grow">ID（任意）<input id="newCardId" type="text" maxlength="100" placeholder="CARD-001" class="full" autocomplete="off"></label></div>${cardDetailFields()}<textarea id="newCardText" maxlength="10000" placeholder="効果・説明" rows="3"></textarea></section><div class="catalog-filters"><label>カード名・ID・タグ・効果<input id="catalogSearch" type="search" maxlength="200" value="${escapeHTML(catalogUi.query)}" placeholder="カード名・ID・タグ・効果で検索" autocomplete="off"></label><label>カード種別<select id="catalogType"><option value="">すべて</option>${types}</select></label></div><div id="catalogResults">${catalogResultsHTML()}</div><div class="modal-footer catalog-footer"><button data-action="catalog-return-decks" class="primary">${appPage === "deck" ? "デッキに戻る" : "デッキ管理へ"}</button><button data-action="close-modal">閉じる</button></div>`, "catalog")
}
function handleCatalogInput(element) {
    if (element.id !== "catalogSearch") return false
    catalogUi.query = element.value
    catalogUi.page = 0
    renderCatalogResults()
    return true
}
function handleCatalogChange(element) {
    if (element.id !== "catalogType") return false
    catalogUi.cardType = Object.hasOwn(textCardTypes, element.value) ? element.value : ""
    catalogUi.page = 0
    renderCatalogResults()
    return true
}
function handleCatalogAction(action, button) {
    if (action === "catalog-edit") {
        catalogUi.editing = catalogUi.editing === button.dataset.definition ? "" : button.dataset.definition
        const list = document.querySelector(".catalog-list")
        const scrollTop = list?.scrollTop || 0
        renderCatalogResults()
        const updated = document.querySelector(".catalog-list")
        if (updated) updated.scrollTop = scrollTop
        return true
    }
    if (action === "catalog-page") {
        if (!button.disabled) {
            catalogUi.page += Number(button.dataset.delta) === -1 ? -1 : 1
            catalogUi.editing = ""
            renderCatalogResults()
        }
        return true
    }
    return false
}

// CATALOG_UI_END
function parseCardId(raw, exceptDefinition = "") {
    const value = String(raw ?? "").trim()
    if (!value) return ""
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Error("IDは100文字以内の半角英数字・ハイフン・アンダーバーで入力してください。")
    if (["__proto__", "prototype", "constructor"].includes(value)) throw new Error("このIDは使用できません。別のIDを入力してください。")
    if (Object.entries(state.catalog).some(([id, item]) => id !== exceptDefinition && item.sourceCardKey === value)) throw new Error("同じIDのカードが既に登録されています。")
    return value
}

function updateCatalogCardId(definitionId, raw) {
    if (replay.mode === "replay" || !Object.hasOwn(state.catalog, definitionId) || isColorDefinition(state.catalog[definitionId])) return false
    try {
        const value = parseCardId(raw, definitionId)
        if ((state.catalog[definitionId].sourceCardKey || "") === value) return true
        return transact("カードのIDを変更", () => {
            if (value) state.catalog[definitionId].sourceCardKey = value
            else delete state.catalog[definitionId].sourceCardKey
        })
    } catch (error) {notify(error.message, true); return false}
}

function addTextCard() {
    const name = byId("newCardName").value.trim()
    const text = byId("newCardText").value
    if (!name) {notify("カード名を入力してください。", true); return false}
    try {
        const sourceCardKey = parseCardId(byId("newCardId").value)
        const cardType = parseCardDetail("cardType", byId("newCardType").value || "other")
        const details = {cardType, cost: cardType === "channel" ? null : parseCardDetail("cost", byId("newCardCost").value), className: parseCardDetail("className", readCardDetailClasses()), power: parseCardDetail("power", byId("newCardPower").value), colors: cardType === "liver" ? readCardDetailColors() : [], tags: cardTypeSupportsTags(cardType) ? parseCardDetail("tags", byId("newCardTags").value) : [], restriction: parseCardDetail("restriction", byId("newCardRestriction").value)}
        const added = transact("文字カードを登録", () => {state.catalog[uid("definition")] = {name, text, asset: "", ...details, ...(sourceCardKey ? {sourceCardKey} : {})}})
        if (added) showCatalog()
        return added
    } catch (error) {notify(error.message, true); return false}
}
// DECK_EDITOR_UI_START
let deckDrafts = null
let channelDrafts = null
let deckQuantityTouched = {}
const deckEditorUi = {query: "", cardType: "", className: "", sort: "registered", page: 0, currentPage: 0, editingQuantity: ""}
const deckEditorPageSize = 20
const deckEditorSorts = {registered: "登録順", name: "カード名", cost: "レベルが低い順", power: "パワーが高い順", type: "カード種別"}
const deckEditorCollator = new Intl.Collator("ja", {numeric: true, sensitivity: "base"})

function isDeckChannelDefinition(id) {
    return Object.hasOwn(state.catalog, id) && !isColorDefinition(state.catalog[id]) && textCardType(state.catalog[id]) === "channel"
}
function isDeckMainDefinition(id) {
    return Object.hasOwn(state.catalog, id) && !isColorDefinition(state.catalog[id]) && textCardType(state.catalog[id]) !== "channel"
}
function deckCardCountLimit(catalog, entries, definition) {
    if (catalog[definition]?.irisOne !== true) return 500
    return entries.some(entry => entry.definition !== definition && entry.count > 0 && catalog[entry.definition]?.irisOne === true) ? 0 : 1
}
function validateIrisOneDeck(catalog, entries) {
    const count = entries.reduce((total, entry) => total + (catalog[entry.definition]?.irisOne === true ? entry.count : 0), 0)
    if (count > 1) throw new Error("アイリスワンはデッキに合計1枚までです。")
}
function normalizeDeckDraft(player) {
    deckDrafts[player] = (deckDrafts[player] || []).filter(entry => entry.count > 0 && isDeckMainDefinition(entry.definition))
    if (!isDeckChannelDefinition(channelDrafts[player])) channelDrafts[player] = ""
}
function beginDeckEditor(player = state.active) {
    deckDrafts = copy(state.decklists)
    channelDrafts = copy(state.channelDefinitions)
    deckQuantityTouched = Object.fromEntries(playerIds.map(id => [id, new Set()]))
    for (const id of playerIds) normalizeDeckDraft(id)
    Object.assign(deckEditorUi, {query: "", cardType: "", className: "", sort: "registered", page: 0, currentPage: 0, editingQuantity: ""})
    editorPlayer = visiblePlayerIds().includes(player) ? player : "p1"
    showDeckEditor()
}
function setDeckDraftQuantity(definition, rawValue, keepZero = false) {
    if (!deckDrafts) return false
    if (!isDeckMainDefinition(definition)) {
        deckDrafts[editorPlayer] = (deckDrafts[editorPlayer] || []).filter(entry => entry.definition !== definition)
        return false
    }
    const list = deckDrafts[editorPlayer] || (deckDrafts[editorPlayer] = [])
    const index = list.findIndex(item => item.definition === definition)
    const maximum = Math.max(list[index]?.count ?? 0, deckCardCountLimit(state.catalog, list, definition))
    const count = integer(rawValue, 0, maximum, 0)
    if (index >= 0) {
        if (count > 0 || keepZero) list[index].count = count
        else list.splice(index, 1)
    } else if (count > 0) list.push({definition, count})
    return true
}
function collectDeckDraft() {
    if (!deckDrafts) return
    // Input events own edited quantities. Old copies of an input must not overwrite them.
    for (const element of document.querySelectorAll("[data-deck-quantity]")) {
        if (!deckQuantityTouched[editorPlayer]?.has(element.dataset.deckQuantity)) setDeckDraftQuantity(element.dataset.deckQuantity, element.value)
    }
    const select = byId("channelDefinition")
    if (select) {
        const value = select.value
        channelDrafts[editorPlayer] = isDeckChannelDefinition(value) ? value : ""
    }
    deckEditorUi.editingQuantity = ""
    normalizeDeckDraft(editorPlayer)
}
function deckTotal(renderCurrent = true) {
    const entries = (deckDrafts?.[editorPlayer] || []).filter(entry => entry.count > 0 && isDeckMainDefinition(entry.definition))
    const total = entries.reduce((sum, item) => sum + item.count, 0)
    const counter = byId("deckTotal")
    if (counter) counter.textContent = `山札 ${total}枚`
    const summary = byId("deckCurrentSummary")
    if (summary) summary.textContent = `山札 ${total}枚 · ${entries.length}種類`
    if (renderCurrent) renderDeckCurrentContents()
    return total
}
function deckCurrentContentsHTML() {
    const channel = channelDrafts?.[editorPlayer] || ""
    const entries = (deckDrafts?.[editorPlayer] || []).filter(entry => isDeckMainDefinition(entry.definition)
        && (entry.count > 0 || entry.definition === deckEditorUi.editingQuantity))
    const total = entries.reduce((sum, entry) => sum + entry.count, 0)
    const kinds = entries.filter(entry => entry.count > 0).length
    const pages = Math.max(1, Math.ceil(entries.length / deckEditorPageSize))
    deckEditorUi.currentPage = integer(deckEditorUi.currentPage, 0, pages - 1, 0)
    const start = deckEditorUi.currentPage * deckEditorPageSize
    const rows = entries.slice(start, start + deckEditorPageSize).map(entry => {
        const item = state.catalog[entry.definition]
        return `<div class="deck-current-row">${miniature(item)}<div class="deck-current-info"><strong>${escapeHTML(item.name)}</strong>${item.sourceCardKey ? `<small>${escapeHTML(item.sourceCardKey)}</small>` : ""}</div><label class="deck-current-quantity">枚数<input data-current-deck-quantity="${entry.definition}" aria-label="${escapeHTML(item.name)}${item.sourceCardKey ? ` (${escapeHTML(item.sourceCardKey)})` : ""}の枚数（いまのデッキ）" type="number" min="0" max="500" step="1" value="${entry.count}"></label></div>`
    }).join("")
    const channelItem = isDeckChannelDefinition(channel) ? state.catalog[channel] : null
    return `<div id="deckCurrentSummary" class="deck-current-summary" role="status">山札 ${total}枚 · ${kinds}種類</div><div class="deck-current-channel"><span>チャンネル</span><strong>${channelItem ? escapeHTML(channelItem.name) : "未設定"}</strong>${channelItem?.sourceCardKey ? `<small>${escapeHTML(channelItem.sourceCardKey)}</small>` : ""}</div><div class="deck-current-list">${rows || `<p class="muted">まだカードが入っていません。カード一覧で枚数を指定してください。</p>`}</div>${pages > 1 ? `<div class="deck-current-pagination"><button class="small" data-action="deck-current-prev" ${deckEditorUi.currentPage === 0 ? "disabled" : ""}>前へ</button><span>${deckEditorUi.currentPage + 1} / ${pages}</span><button class="small" data-action="deck-current-next" ${deckEditorUi.currentPage + 1 >= pages ? "disabled" : ""}>次へ</button></div>` : ""}`
}
function renderDeckCurrentContents() {
    const contents = byId("deckCurrentContents")
    if (!contents) return
    const scrollTop = document.querySelector(".deck-current-list")?.scrollTop || 0
    contents.innerHTML = deckCurrentContentsHTML()
    const list = document.querySelector(".deck-current-list")
    if (list) list.scrollTop = scrollTop
}
function syncDeckQuantityInputs(definition, value, source) {
    const inputs = [...document.querySelectorAll("[data-deck-quantity]"), ...document.querySelectorAll("[data-current-deck-quantity]")]
    for (const input of inputs) {
        if (input !== source && (input.dataset.deckQuantity || input.dataset.currentDeckQuantity) === definition) input.value = String(value)
    }
}
function updateDeckQuantityInput(element, commit = false) {
    const definition = element.dataset.deckQuantity || element.dataset.currentDeckQuantity
    if (!definition) return false
    const current = !!element.dataset.currentDeckQuantity
    deckEditorUi.editingQuantity = current && !commit ? definition : ""
    setDeckDraftQuantity(definition, element.value, !commit)
    if (!deckQuantityTouched[editorPlayer]) deckQuantityTouched[editorPlayer] = new Set()
    deckQuantityTouched[editorPlayer].add(definition)
    const count = (deckDrafts?.[editorPlayer] || []).find(entry => entry.definition === definition)?.count || 0
    if (commit) element.value = String(count)
    syncDeckQuantityInputs(definition, count, element)
    // A current-deck input keeps its DOM while typing and while using its spinner.
    deckTotal(!current || (commit && count === 0))
    return true
}
function filteredDeckEntries() {
    const normalize = value => String(value).normalize("NFKC").toLocaleLowerCase("ja")
    const terms = normalize(deckEditorUi.query).trim().split(/\s+/).filter(Boolean)
    const entries = Object.entries(state.catalog).filter(([id, item]) => isDeckMainDefinition(id)
        && (!deckEditorUi.cardType || textCardType(item) === deckEditorUi.cardType)
        && (!deckEditorUi.className || cardClasses(item).includes(deckEditorUi.className))
        && terms.every(term => normalize(`${item.name} ${item.sourceCardKey || ""} ${cardTags(item).map(tag => `#${tag}`).join(" ")} ${item.text || ""}`).includes(term)))
    if (deckEditorUi.sort === "registered") return entries
    const types = Object.keys(textCardTypes)
    const valueForSort = item => deckEditorUi.sort === "cost" ? (textCardType(item) === "channel" ? null : item.cost)
        : deckEditorUi.sort === "power" ? (textCardType(item) === "liver" ? item.power : null) : types.indexOf(textCardType(item))
    return entries.sort((left, right) => {
        if (deckEditorUi.sort === "name") return deckEditorCollator.compare(left[1].name, right[1].name)
        const a = valueForSort(left[1]), b = valueForSort(right[1])
        const aMissing = a === undefined || a === null, bMissing = b === undefined || b === null
        if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1
        return deckEditorUi.sort === "power" ? b - a : a - b
    })
}
function deckEditorResultsHTML() {
    const entries = filteredDeckEntries()
    const pages = Math.max(1, Math.ceil(entries.length / deckEditorPageSize))
    deckEditorUi.page = integer(deckEditorUi.page, 0, pages - 1, 0)
    const start = deckEditorUi.page * deckEditorPageSize
    const quantities = Object.fromEntries((deckDrafts?.[editorPlayer] || []).map(item => [item.definition, item.count]))
    const rows = entries.slice(start, start + deckEditorPageSize).map(([id, item]) => {
        const effect = Array.from(String(item.text || "").replace(/\s+/g, " ").trim()).slice(0, 75).join("")
        return `<div class="deck-editor-row">${miniature(item)}<div class="deck-editor-card-info"><strong>${escapeHTML(item.name)}</strong><div class="deck-editor-card-summary">${escapeHTML(libraryCardSummary(item))}</div>${effect ? `<div class="deck-editor-effect">${escapeHTML(effect)}</div>` : ""}</div><label>枚数<input data-deck-quantity="${id}" aria-label="${escapeHTML(item.name)}${item.sourceCardKey ? ` (${escapeHTML(item.sourceCardKey)})` : ""}の枚数" type="number" min="0" max="500" step="1" value="${quantities[id] || 0}"></label></div>`
    }).join("")
    const summary = entries.length ? `${entries.length}種類中 ${start + 1}〜${Math.min(start + deckEditorPageSize, entries.length)}種類` : "0種類"
    return `<div class="deck-editor-summary">${summary}</div><div class="deck-editor-list">${rows || `<p class="muted">${Object.values(state.catalog).some(item => !isColorDefinition(item)) ? "条件に一致するカードがありません。" : "カード登録から画像または文字カードを追加してください。"}</p>`}</div><div class="deck-editor-pagination"><button class="small" data-action="deck-editor-prev" ${deckEditorUi.page === 0 ? "disabled" : ""}>前へ</button><span>${deckEditorUi.page + 1} / ${pages}</span><button class="small" data-action="deck-editor-next" ${deckEditorUi.page + 1 >= pages ? "disabled" : ""}>次へ</button></div>`
}
function renderDeckEditorResults() {
    const results = byId("deckEditorResults")
    if (results) results.innerHTML = deckEditorResultsHTML()
    deckTotal()
}
function showDeckEditor() {
    if (!deckDrafts || !channelDrafts) return beginDeckEditor()
    if (!state.showOpponent) editorPlayer = "p1"
    const channel = channelDrafts[editorPlayer] || ""
    const entries = Object.entries(state.catalog).filter(([, item]) => !isColorDefinition(item))
    const channelOptions = entries.filter(([id]) => isDeckChannelDefinition(id)).map(([id, item]) => `<option value="${id}" ${id === channel ? "selected" : ""}>${escapeHTML(item.name)}${item.sourceCardKey ? ` (${escapeHTML(item.sourceCardKey)})` : ""}</option>`).join("")
    const typeOptions = Object.entries(textCardTypes).filter(([value]) => value !== "channel").map(([value, label]) => `<option value="${value}" ${deckEditorUi.cardType === value ? "selected" : ""}>${label}</option>`).join("")
    const classOptions = textCardClasses.map(value => `<option value="${value}" ${deckEditorUi.className === value ? "selected" : ""}>${value}</option>`).join("")
    const sortOptions = Object.entries(deckEditorSorts).map(([value, label]) => `<option value="${value}" ${deckEditorUi.sort === value ? "selected" : ""}>${label}</option>`).join("")
    openModal("デッキ編集", `<div class="modal-toolbar"><label>編集する側<select id="editorPlayer">${visiblePlayerIds().map(player => `<option value="${player}" ${player === editorPlayer ? "selected" : ""}>${escapeHTML(state.players[player].name)}</option>`).join("")}</select></label><strong id="deckTotal"></strong>${state.showOpponent ? `<button data-action="deck-copy-other" class="small">この入力をもう片側へコピー</button>` : ""}</div><div class="control-group"><label for="channelDefinition">チャンネル（1枚）</label><select id="channelDefinition" class="full"><option value="" ${channel ? "" : "selected"}>未設定</option>${channelOptions}</select><p class="help-note">選んだカードをチャンネルに1枚置きます。このカードは山札の枚数に含めません。</p></div><div class="deck-editor-workspace"><div class="deck-editor-browser"><h3>カードを探す</h3><div class="deck-editor-filters"><label>カード名・ID・タグ・効果<input id="deckEditorSearch" type="search" value="${escapeHTML(deckEditorUi.query)}" placeholder="名前やIDで検索" autocomplete="off"></label><label>カード種別<select id="deckEditorType"><option value="">すべて</option>${typeOptions}</select></label><label>クラス<select id="deckEditorClass"><option value="">すべて</option>${classOptions}</select></label><label>並び順<select id="deckEditorSort">${sortOptions}</select></label></div><div id="deckEditorResults">${deckEditorResultsHTML()}</div></div><aside class="deck-editor-current" aria-label="いまのデッキ"><h3>いまのデッキ</h3><div id="deckCurrentContents">${deckCurrentContentsHTML()}</div></aside></div><p class="help-note">公式のデッキ枚数・同名枚数・構築条件は判定しません。デッキは各500枚までです。</p><div class="modal-footer"><button data-action="catalog">カード登録</button><button data-action="deck-export">画像出力</button><button data-action="apply-deck" class="primary">デッキを保存</button>${state.showOpponent ? `<button data-action="apply-both-decks">両方のデッキを保存</button>` : ""}</div><p class="help-note">反映した側の通常カードを置き換え、山札とチャンネルを作り直します。カラーカードは現在の位置に保持します。シャッフルと初期手札は基本操作から指定してください。</p>`, "deck-editor")
    deckTotal()
}
function handleDeckEditorInput(element) {
    if (element.id === "deckEditorSearch") {
        collectDeckDraft()
        deckEditorUi.query = element.value
        deckEditorUi.page = 0
        renderDeckEditorResults()
        return true
    }
    return updateDeckQuantityInput(element)
}
function handleDeckEditorChange(element) {
    if (updateDeckQuantityInput(element, true)) return true
    if (element.id === "editorPlayer") {
        collectDeckDraft()
        editorPlayer = visiblePlayerIds().includes(element.value) ? element.value : "p1"
        deckEditorUi.page = 0
        deckEditorUi.currentPage = 0
        showDeckEditor()
        return true
    }
    if (element.id === "channelDefinition") {
        collectDeckDraft()
        deckEditorUi.page = 0
        renderDeckEditorResults()
        return true
    }
    const field = {deckEditorType: "cardType", deckEditorClass: "className", deckEditorSort: "sort"}[element.id]
    if (field) {
        collectDeckDraft()
        const allowed = field === "cardType" ? ["", ...Object.keys(textCardTypes).filter(type => type !== "channel")] : field === "className" ? ["", ...textCardClasses] : Object.keys(deckEditorSorts)
        deckEditorUi[field] = allowed.includes(element.value) ? element.value : field === "sort" ? "registered" : ""
        deckEditorUi.page = 0
        renderDeckEditorResults()
        return true
    }
    return false
}
function handleDeckEditorAction(action, button) {
    if (action === "deck-export") {showDeckExportPreview(button); return true}
    if (action === "deck-export-save") {saveDeckExportImage(); return true}
    if (action === "deck-export-back") {clearDeckExportPreview(); showDeckEditor(); return true}
    if (["deck-current-prev", "deck-current-next"].includes(action)) {
        if (button?.disabled) return true
        collectDeckDraft()
        deckEditorUi.currentPage += action === "deck-current-next" ? 1 : -1
        renderDeckCurrentContents()
        const list = document.querySelector(".deck-current-list")
        if (list) list.scrollTop = 0
        return true
    }
    if (!["deck-editor-prev", "deck-editor-next"].includes(action)) return false
    if (button?.disabled) return true
    collectDeckDraft()
    deckEditorUi.page += action === "deck-editor-next" ? 1 : -1
    renderDeckEditorResults()
    return true
}

// DECK_EDITOR_UI_END
// DECK_IMAGE_EXPORT_START
let deckExportPreviewURL = ""
let deckExportFileName = ""
const deckExportColors = {R: "#ed2946", O: "#ff8918", Y: "#f3c900", G: "#12ae50", B: "#149bea", I: "#3f49dd", V: "#9c35dc"}
const deckExportLevelColumnsPerRow = 12
const deckExportLevelRowHeight = 140

function deckColorCounts(entries) {
    const counts = Object.fromEntries(nijiColors.map(color => [color, 0]))
    for (const {item, count} of entries) {
        for (const color of liverCardColors(item)) counts[color] += count
    }
    return counts
}

function deckLevelColumns(entries) {
    const counts = new Map()
    let unknown = 0
    for (const {item, count} of entries) {
        if (!count) continue
        const level = item.cost
        if (Number.isInteger(level) && level >= 0 && level <= 999) counts.set(level, (counts.get(level) || 0) + count)
        else unknown += count
    }
    const highest = Math.max(7, ...counts.keys())
    const levels = highest <= 12
        ? Array.from({length: highest + 1}, (_, level) => level)
        : [...new Set([0, 1, 2, 3, 4, 5, 6, 7, ...counts.keys()])].sort((a, b) => a - b)
    const columns = levels.map(level => ({label: String(level), count: counts.get(level) || 0}))
    if (unknown) columns.push({label: "未設定", count: unknown})
    return columns
}

function deckExportBox(context, x, y, width, height, radius, fill, stroke = "") {
    const r = Math.min(radius, width / 2, height / 2)
    context.beginPath()
    context.moveTo(x + r, y)
    context.arcTo(x + width, y, x + width, y + height, r)
    context.arcTo(x + width, y + height, x, y + height, r)
    context.arcTo(x, y + height, x, y, r)
    context.arcTo(x, y, x + width, y, r)
    context.closePath()
    context.fillStyle = fill
    context.fill()
    if (stroke) {
        context.strokeStyle = stroke
        context.lineWidth = 2
        context.stroke()
    }
}

function deckExportLines(context, value, width, maxLines = 2) {
    const characters = Array.from(String(value ?? "").replace(/\s+/g, " ").trim() || "未設定")
    const lines = []
    let line = ""
    for (const character of characters) {
        if (line && context.measureText(line + character).width > width) {
            lines.push(line)
            line = character
        } else line += character
    }
    if (line) lines.push(line)
    if (lines.length <= maxLines) return lines
    const visible = lines.slice(0, maxLines)
    let last = visible[maxLines - 1]
    while (last && context.measureText(last + "…").width > width) last = Array.from(last).slice(0, -1).join("")
    visible[maxLines - 1] = last + "…"
    return visible
}

function deckExportText(context, value, x, y, width, lineHeight, maxLines = 2) {
    const lines = deckExportLines(context, value, width, maxLines)
    for (const [index, line] of lines.entries()) context.fillText(line, x, y + index * lineHeight)
    return lines.length
}

function deckExportBadge(context, x, y, count) {
    context.save()
    context.font = "800 23px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    const label = `×${count}`
    const width = Math.max(53, Math.ceil(context.measureText(label).width) + 22)
    deckExportBox(context, x, y, width, 36, 18, "#213e55")
    context.fillStyle = "#fff"
    context.textAlign = "center"
    context.fillText(label, x + width / 2, y + 26)
    context.restore()
}

function drawDeckExportDistributions(context, colorCounts, levelColumns, x, y, width) {
    context.save()
    const colorWidth = 304
    const curveOffset = colorWidth + 20
    const curveX = x + curveOffset
    const curveWidth = width - curveOffset
    context.fillStyle = "#53738b"
    context.font = "800 23px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillText("色", x, y)
    context.fillText("コストカーブ（レベル別枚数）", curveX, y)

    const colorColumnWidth = colorWidth / 4
    for (const [index, color] of nijiColors.entries()) {
        const left = x + (index % 4) * colorColumnWidth
        const top = y + 18 + Math.floor(index / 4) * 66
        deckExportBox(context, left, top, colorColumnWidth - 6, 58, 8, "#edf3f8")
        deckExportBox(context, left + 8, top + 19, 20, 20, 10, deckExportColors[color])
        context.fillStyle = "#31536e"
        context.font = "700 23px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        context.fillText(String(colorCounts[color]), left + 33, top + 37, colorColumnWidth - 43)
    }

    const maxCount = Math.max(1, ...levelColumns.map(({count}) => count))
    const columnWidth = curveWidth / Math.min(levelColumns.length, deckExportLevelColumnsPerRow)
    const barWidth = columnWidth - 5
    context.textAlign = "center"
    context.font = "650 19px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    for (const [index, {label, count}] of levelColumns.entries()) {
        const center = curveX + (index % deckExportLevelColumnsPerRow + .5) * columnWidth
        const bottom = y + 133 + Math.floor(index / deckExportLevelColumnsPerRow) * deckExportLevelRowHeight
        const barHeight = count ? Math.max(2, 84 * count / maxCount) : 0
        context.fillStyle = "#dce6ee"
        context.fillRect(center - barWidth / 2, bottom, barWidth, 1)
        if (barHeight) {
            context.fillStyle = "#4c81a6"
            context.fillRect(center - barWidth / 2, bottom - barHeight, barWidth, barHeight)
        }
        context.fillStyle = "#31536e"
        context.fillText(String(count), center, bottom - barHeight - 6)
        context.fillText(label, center, bottom + 25, columnWidth - 4)
    }
    context.restore()
}

function deckExportColorBands(context, item, x, y, height) {
    const colors = liverCardColors(item)
    if (!colors.length) return
    const segment = (height - 61) / 7
    deckExportBox(context, x + 6, y + 37, 12, Math.max(0, height - 61) + 2, 2, "#e3e7eb")
    for (const color of colors) {
        const bandY = y + 38 + nijiColors.indexOf(color) * segment
        context.fillStyle = deckExportColors[color]
        context.fillRect(x + 7, bandY, 10, Math.max(7, segment - 3))
        context.strokeStyle = "#354c62"
        context.lineWidth = 1
        context.strokeRect(x + 7, bandY, 10, Math.max(7, segment - 3))
    }
}

function deckExportTypeSideLabel(context, item, x, y, height) {
    const label = cardTypeSideLabel(item)
    if (!label) return
    const top = y + 43, labelHeight = Math.max(0, height - 59)
    context.save()
    deckExportBox(context, x + 7, top, 12, labelHeight, 2, "#e3edf5")
    context.translate(x + 13, top + labelHeight / 2)
    context.rotate(Math.PI / 2)
    context.fillStyle = "#31536e"
    context.font = "750 11px system-ui, sans-serif"
    context.textAlign = "center"
    context.textBaseline = "middle"
    context.fillText(label, 0, 0, labelHeight)
    context.restore()
}
function deckExportCardStats(context, item, x, y, width, height) {
    context.save()
    context.textAlign = "center"
    context.textBaseline = "alphabetic"
    if (textCardType(item) !== "channel" && item.cost !== undefined && item.cost !== null) {
        deckExportBox(context, x + 8, y + 8, 36, 30, 6, "#e1eef8", "#b7ccdc")
        context.fillStyle = "#325b79"
        context.font = "800 19px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        context.fillText(String(item.cost), x + 26, y + 30, 31)
    }
    if (textCardType(item) === "liver" && item.power !== undefined && item.power !== null) {
        context.font = "800 17px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        const label = String(item.power)
        const badgeWidth = Math.max(39, Math.ceil(context.measureText(label).width) + 16)
        deckExportBox(context, x + width - badgeWidth - 7, y + height - 30, badgeWidth, 24, 5, "#fff4db", "#dfcda7")
        context.fillStyle = "#856a36"
        context.fillText(label, x + width - badgeWidth / 2 - 7, y + height - 12)
    }
    context.restore()
}
function deckExportTextCard(context, item, x, y, width, height) {
    const channel = textCardType(item) === "channel"
    const hasSideMark = liverCardColors(item).length > 0 || Boolean(cardTypeSideLabel(item))
    context.save()
    const gradient = context.createLinearGradient(x, y, x + width, y + height)
    gradient.addColorStop(0, "#fafdff")
    gradient.addColorStop(1, channel ? "#e9eef8" : "#e7f1f8")
    deckExportBox(context, x, y, width, height, 8, gradient, "#bacbd9")
    deckExportColorBands(context, item, x, y, height)
    deckExportTypeSideLabel(context, item, x, y, height)
    const initials = cardClassInitials(cardClasses(item))
    if (initials) {
        context.font = "800 19px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        const badgeWidth = Math.min(width - 56, Math.max(34, Math.ceil(context.measureText(initials).width) + 12))
        deckExportBox(context, x + width - badgeWidth - 8, y + 8, badgeWidth, 30, 6, "#f1ebf9", "#d3c6e0")
        context.fillStyle = "#695982"
        context.textAlign = "center"
        context.fillText(initials, x + width - badgeWidth / 2 - 8, y + 30, badgeWidth - 8)
    }
    context.fillStyle = "#b8cfde"
    context.font = channel ? "700 63px system-ui, sans-serif" : "700 49px system-ui, sans-serif"
    context.textAlign = "center"
    context.fillText("◇", x + width / 2, y + height * .49)
    context.fillStyle = "#31536e"
    context.font = channel ? "750 29px system-ui, 'Yu Gothic', Meiryo, sans-serif" : "750 20px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    const lines = deckExportLines(context, item.name, width - (hasSideMark ? 46 : 30), channel ? 2 : 3)
    const lineHeight = channel ? 36 : 25
    const first = y + height * .59 - (lines.length - 1) * lineHeight / 2
    for (const [index, line] of lines.entries()) context.fillText(line, x + width / 2 + (hasSideMark ? 6 : 0), first + index * lineHeight)
    deckExportCardStats(context, item, x, y, width, height)
    context.restore()
}

async function deckExportLoadImage(item) {
    return loadCardImageSource(await resolveCardImageURL(item))
}

async function deckExportCard(context, item, x, y, width, height, count) {
    const image = await deckExportLoadImage(item)
    if (image?.naturalWidth && image?.naturalHeight) {
        deckExportBox(context, x, y, width, height, 8, "#fff", "#bacbd9")
        const scale = Math.min((width - 4) / image.naturalWidth, (height - 4) / image.naturalHeight)
        const imageWidth = image.naturalWidth * scale, imageHeight = image.naturalHeight * scale
        context.drawImage(image, x + (width - imageWidth) / 2, y + (height - imageHeight) / 2, imageWidth, imageHeight)
        deckExportColorBands(context, item, x, y, height)
        deckExportTypeSideLabel(context, item, x, y, height)
        deckExportCardStats(context, item, x, y, width, height)
    } else deckExportTextCard(context, item, x, y, width, height)
    deckExportBadge(context, x + (liverCardColors(item).length || cardTypeSideLabel(item) ? 24 : 8), y + height - 44, count)
}

async function buildDeckExportCanvas(player, entries, channel, titleOverride = "") {
    const width = 1800, margin = 54, visualWidth = 1162, listX = 1246, listWidth = 500
    const colorCounts = deckColorCounts(entries), levelColumns = deckLevelColumns(entries)
    const extraChartHeight = (Math.ceil(levelColumns.length / deckExportLevelColumnsPerRow) - 1) * deckExportLevelRowHeight
    const mainY = 423 + extraChartHeight
    const gridX = 79, gridY = mainY + 86, columns = 7, cardWidth = 140, cardHeight = 196, columnStep = 162, rowStep = 226
    const listY = 490, dense = entries.length > 120
    const measure = document.createElement("canvas").getContext("2d")
    const rows = entries.map(({item}) => {
        measure.font = `${dense ? 15 : 18}px system-ui, 'Yu Gothic', Meiryo, sans-serif`
        const nameLines = deckExportLines(measure, item.name, 316, dense ? 1 : 2)
        measure.font = `${dense ? 12 : 14}px system-ui, 'Yu Gothic', Meiryo, sans-serif`
        const id = item.sourceCardKey ? `ID: ${item.sourceCardKey}` : "ID未設定"
        const idLines = dense ? [id] : deckExportLines(measure, id, 316, 4)
        return {nameLines, idLines, height: dense ? 50 : Math.max(60, nameLines.length * 23 + idLines.length * 18 + 16)}
    })
    const listHeight = rows.reduce((sum, row) => sum + row.height, 0)
    const gridRows = Math.ceil(entries.length / columns)
    const height = Math.max(1020, gridY + Math.max(1, gridRows) * rowStep + 70, listY + listHeight + 80)
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("画像の描画を開始できませんでした。")
    context.fillStyle = "#edf3f8"
    context.fillRect(0, 0, width, height)
    context.fillStyle = "#23435d"
    context.fillRect(0, 0, width, 129)
    context.fillStyle = "#fff"
    context.font = "800 46px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillText(titleOverride || "デッキリスト", margin, 67, 1100)
    context.font = "600 24px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillStyle = "#c8deed"
    context.fillText("NijinanaSimulator", margin + 2, 105)
    context.textAlign = "right"
    context.font = "700 27px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillStyle = "#fff"
    if (!titleOverride) context.fillText(state.players[player].name, width - margin, 61, 560)
    context.font = "500 20px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillStyle = "#c8deed"
    context.fillText(`山札 ${entries.reduce((sum, entry) => sum + entry.count, 0)}枚 · ${entries.length}種類`, width - margin, 101)
    context.textAlign = "left"
    for (const [index, color] of nijiColors.entries()) {
        context.fillStyle = deckExportColors[color]
        context.fillRect(index * width / 7, 124, Math.ceil(width / 7), 5)
    }
    deckExportBox(context, margin, 158, visualWidth, mainY - 176, 16, "#fff", "#d5e2eb")
    deckExportBox(context, margin, mainY, visualWidth, height - mainY - 60, 16, "#fff", "#d5e2eb")
    deckExportBox(context, listX, 158, listWidth, height - 218, 16, "#fff", "#d5e2eb")
    context.fillStyle = "#53738b"
    context.font = "800 19px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillText("CHANNEL / チャンネル", margin + 30, 196)
    context.fillText("DECK / 山札", margin + 30, mainY + 41)
    context.fillText("CARD LIST / カード一覧", listX + 27, 200)
    context.font = "700 20px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillStyle = "#355773"
    context.fillText("チャンネル", listX + 27, 249)
    context.fillText(`山札　${entries.length}種類`, listX + 27, 451)
    context.strokeStyle = "#dce6ee"
    context.lineWidth = 2
    context.beginPath()
    context.moveTo(listX + 27, 416)
    context.lineTo(listX + listWidth - 27, 416)
    context.stroke()
    if (channel) {
        await deckExportCard(context, channel, margin + 31, 213, 278, 176, 1)
        context.fillStyle = "#31536e"
        context.font = "700 22px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        deckExportText(context, channel.name, listX + 28, 307, 350, 28, 2)
        context.fillStyle = "#788fa2"
        context.font = "500 14px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        deckExportText(context, channel.sourceCardKey ? `ID: ${channel.sourceCardKey}` : "ID未設定", listX + 28, 362, 410, 17, 3)
        deckExportBadge(context, listX + listWidth - 92, 279, 1)
    } else {
        deckExportBox(context, margin + 31, 213, 278, 176, 8, "#f3f7fa", "#d5e2eb")
        context.fillStyle = "#899dad"
        context.font = "600 20px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        context.fillText("チャンネル未設定", margin + 68, 308)
        context.fillText("未設定", listX + 28, 308)
    }
    drawDeckExportDistributions(context, colorCounts, levelColumns, margin + 346, 227, visualWidth - 376)
    if (!entries.length) {
        context.fillStyle = "#899dad"
        context.font = "600 24px system-ui, 'Yu Gothic', Meiryo, sans-serif"
        context.fillText("山札にカードがありません", margin + 30, mainY + 140)
    }
    for (const [index, entry] of entries.entries()) {
        const x = gridX + index % columns * columnStep
        const y = gridY + Math.floor(index / columns) * rowStep
        await deckExportCard(context, entry.item, x, y, cardWidth, cardHeight, entry.count)
        context.fillStyle = "#8196a7"
        context.font = "600 15px system-ui, sans-serif"
        context.textAlign = "right"
        context.fillText(String(index + 1).padStart(2, "0"), x + cardWidth - 2, y + cardHeight + 19)
        context.textAlign = "left"
    }
    let rowY = listY
    for (const [index, entry] of entries.entries()) {
        const row = rows[index]
        if (index % 2 === 0) deckExportBox(context, listX + 18, rowY, listWidth - 36, row.height, 6, "#f4f8fb")
        context.fillStyle = "#8a9faf"
        context.font = "700 15px system-ui, sans-serif"
        context.fillText(String(index + 1).padStart(2, "0"), listX + 29, rowY + (row.height + 11) / 2)
        context.fillStyle = "#344f65"
        context.font = `650 ${dense ? 15 : 18}px system-ui, 'Yu Gothic', Meiryo, sans-serif`
        const nameY = rowY + (dense ? 20 : 26)
        for (const [lineIndex, line] of row.nameLines.entries()) context.fillText(line, listX + 69, nameY + lineIndex * (dense ? 18 : 23))
        context.fillStyle = "#7b91a2"
        context.font = `500 ${dense ? 12 : 14}px system-ui, 'Yu Gothic', Meiryo, sans-serif`
        const idY = rowY + (dense ? 39 : 26 + row.nameLines.length * 23 - 4)
        for (const [lineIndex, line] of row.idLines.entries()) context.fillText(line, listX + 69, idY + lineIndex * (dense ? 15 : 18), 316)
        context.font = "800 19px system-ui, sans-serif"
        context.textAlign = "right"
        context.fillStyle = "#315d7d"
        context.fillText(`×${entry.count}`, listX + listWidth - 28, rowY + (row.height + 13) / 2)
        context.textAlign = "left"
        rowY += row.height
    }
    context.fillStyle = "#7c92a4"
    context.font = "500 17px system-ui, 'Yu Gothic', Meiryo, sans-serif"
    context.fillText("NijinanaSimulator", margin, height - 27)
    return canvas
}

function clearDeckExportPreview() {
    if (deckExportPreviewURL) URL.revokeObjectURL(deckExportPreviewURL)
    deckExportPreviewURL = ""
    deckExportFileName = ""
}

async function showDeckExportPreview(button) {
    if (modalKind !== "deck-editor" || button.disabled) return
    collectDeckDraft()
    const player = editorPlayer
    const entries = (deckDrafts[player] || []).filter(entry => entry.count > 0 && isDeckMainDefinition(entry.definition))
        .map(entry => ({item: state.catalog[entry.definition], count: entry.count}))
    const channel = isDeckChannelDefinition(channelDrafts[player]) ? state.catalog[channelDrafts[player]] : null
    if (!channel && !entries.length) return notify("チャンネルか山札のカードを設定してください。", true)
    if (entries.reduce((sum, entry) => sum + entry.count, 0) > 500) return notify("デッキは500枚までです。", true)
    const original = button.textContent
    button.disabled = true
    button.textContent = "画像を作成中…"
    try {
        const canvas = await buildDeckExportCanvas(player, entries, channel)
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"))
        if (!blob) throw new Error("PNG画像を作成できませんでした。")
        if (modalKind !== "deck-editor" || !byId("modal").open || !button.isConnected) return
        clearDeckExportPreview()
        deckExportPreviewURL = URL.createObjectURL(blob)
        deckExportFileName = `NijinanaSimulator_deck_${player}_${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.png`
        openModal("デッキ画像の確認", `<p class="help-note">編集中のデッキを画像にしました。内容を確認してPNGで保存できます。</p><div class="deck-export-preview"><img src="${deckExportPreviewURL}" alt="${escapeHTML(state.players[player].name)}のデッキ画像"></div><div class="modal-footer"><button data-action="deck-export-back">デッキ編集に戻る</button><button data-action="deck-export-save" class="primary">PNG画像を保存</button></div>`, "deck-export")
    } catch (error) {
        console.error("Deck image export failed", error)
        notify(`デッキ画像を作成できませんでした。 ${error.message}`, true)
    } finally {
        if (button.isConnected) {
            button.disabled = false
            button.textContent = original
        }
    }
}

function saveDeckExportImage() {
    if (!deckExportPreviewURL) return notify("デッキ画像がありません。", true)
    const anchor = document.createElement("a")
    anchor.href = deckExportPreviewURL
    anchor.download = deckExportFileName
    anchor.click()
    notify("PNG画像を保存します。ブラウザの保存先を確認してください。")
}
// DECK_IMAGE_EXPORT_END
function applyDeck(both = false) {
    collectDeckDraft()
    const targets = both ? visiblePlayerIds() : [state.showOpponent ? editorPlayer : "p1"]
    for (const player of targets) {
        const count = deckDrafts[player].reduce((sum, item) => sum + item.count, 0)
        if (count > 500) return notify("デッキは各500枚までです。", true)
    }
    if (!transact("デッキ編集の内容から山札とチャンネルを設定", () => {
        for (const player of targets) validateIrisOneDeck(state.catalog, deckDrafts[player])
        for (const player of targets) createDeckRaw(player, deckDrafts[player], channelDrafts[player])
    })) return
    notify("デッキを保存し、山札とチャンネルを更新しました。")
}
function showSettings() {
    const playerSettings = visiblePlayerIds().map(player => `<section><label>プレイヤー名<input id="settingsName_${player}" maxlength="60" value="${escapeHTML(state.players[player].name)}"></label>${state.players[player].meters.map((meter, index) => `<label>カウンター ${index + 1} の名前<input id="settingsMeter_${player}_${index}" maxlength="50" value="${escapeHTML(meter.label)}"></label>`).join("")}</section>`).join("")
    const rows = state.zones.map(zone => {
        const fixedMode = ["deck", "hand"].includes(zone.id)
        const protectedZone = defaultZones().some(item => item.id === zone.id)
        return `<div class="settings-row"><input data-zone-label="${zone.id}" maxlength="80" value="${escapeHTML(zone.label)}" aria-label="ゾーン名"><select data-zone-mode="${zone.id}" ${fixedMode ? "disabled" : ""}><option value="row" ${zone.mode === "row" ? "selected" : ""}>横並び</option><option value="pile" ${zone.mode === "pile" ? "selected" : ""}>山・重ね置き</option>${zone.mode === "hand" ? `<option value="hand" selected>手札</option>` : ""}</select><select data-zone-hidden="${zone.id}" ${zone.id === "hand" ? "disabled" : ""}><option value="false" ${zone.hidden ? "" : "selected"}>表向き</option><option value="true" ${zone.hidden ? "selected" : ""}>裏向き</option></select><button class="small danger" data-action="delete-zone" data-zone="${zone.id}" ${protectedZone ? "disabled" : ""}>削除</button></div>`
    }).join("")
    openModal("ゾーンと表示の設定", `<div class="settings-top">${playerSettings}</div><h3>ゾーン名 / 並べ方 / 移動時の表裏</h3><p class="help-note">参考画像に合わせた基本配置です。ゾーン構成は自分と相手に共通です。相手を非表示にしても、相手のカードやデッキは保持します。「表向き・裏向き」は、そのゾーンに移動したときの既定値です。</p>${rows}<div class="control-row" style="margin-top:16px"><input id="newZoneName" maxlength="80" class="grow" placeholder="新しいゾーンの名前"><select id="newZoneMode"><option value="row">横並び</option><option value="pile">山・重ね置き</option></select><button data-action="add-zone">追加</button></div><p class="help-note">基本エリアは削除できません。山札と手札の並べ方は固定です。追加ゾーンを削除すると、中のカードをログに移します。配置の自由な座標指定やカード同士の付属関係は未対応です。</p><div class="modal-footer"><button class="danger" data-action="clear-board">盤面の通常カードを除く</button><button data-action="apply-settings" class="primary">設定を反映</button></div>`, "settings")
}
function applySettingsRaw() {
    for (const player of visiblePlayerIds()) {
        state.players[player].name = byId(`settingsName_${player}`).value.trim() || state.players[player].name
        for (let index = 0; index < 2; index += 1) state.players[player].meters[index].label = byId(`settingsMeter_${player}_${index}`).value.trim() || `カウンター ${index + 1}`
    }
    for (const zone of state.zones) {
        const label = document.querySelector(`[data-zone-label="${zone.id}"]`)
        const mode = document.querySelector(`[data-zone-mode="${zone.id}"]`)
        const hidden = document.querySelector(`[data-zone-hidden="${zone.id}"]`)
        zone.label = label.value.trim() || zone.label
        if (!["deck", "hand"].includes(zone.id)) zone.mode = mode.value
        zone.hidden = zone.id === "hand" ? false : hidden.value === "true"
    }
}
function addZone() {
    if (state.zones.length >= 40) return notify("ゾーンは40個までです。", true)
    const label = byId("newZoneName").value.trim()
    const mode = byId("newZoneMode").value
    if (!label) return notify("ゾーン名を入力してください。", true)
    transact("新しいゾーンを追加", () => {
        applySettingsRaw()
        const id = uid("zone")
        state.zones.push({id, label, mode, hidden: false})
        for (const player of playerIds) state.locations[player][id] = []
    })
    showSettings()
}
function deleteZone(id) {
    if (defaultZones().some(zone => zone.id === id)) return
    if (!confirm("追加ゾーンを削除し、中のカードをそれぞれのログに移しますか？")) return
    transact("ゾーンを削除", () => {
        applySettingsRaw()
        for (const player of playerIds) {
            moveRaw([...state.locations[player][id]], player, "discard")
            delete state.locations[player][id]
        }
        state.zones = state.zones.filter(zone => zone.id !== id)
    })
    showSettings()
}
function showHelp() {
    openModal("使い方と試作版の範囲", `<div class="help-content"><h3>最初に</h3><p>本アプリは、参考画像の配置を再現した非公式の手動シミュレータです。左にカラーライン7枠、中央にフィールド・セット・チャンネル・ステージ、右に山札とログ、手札のカラーライン側に、7色の位置を保って重ねるにじエリアを用意しています。相手の全フィールドは向かい合う配置で、上ににじエリア、下にフィールド、右にカラーライン、左に山札とログを表示します。初期手札の枚数は任意設定です。カードの効果、合法手、勝敗をプレイヤーが判断してください。</p><h3>カードとデッキを用意する</h3><p>標準のカードは最初から登録されており、すぐにデッキを作れます。起動時にdefault-cards.csvを読み込み、同じIDの標準カードも名前・効果・レベルなどを最新内容へ更新します。空欄やタグ削除も反映し、登録済み画像とCSVにない独自カードは保持します。標準カードの追加・更新はdefault-cards.csvで行います。独自カードは「カード登録」で画像を追加するか、文字カードを手入力できます。文字カードにはIDを入力・編集できます。ライバー・イベント・ステージ・チャンネルにはカンマ区切りでタグを登録でき、空白と#を除いて保存します。タグは詳細画面と検索に使い、カードの表面には表示しません。文字カードの種別はライバー・イベント・ステージ・チャンネル、クラスは太陽・月・彗星・星から複数選べます。左上にレベル、右上にクラスの頭文字、ライバーカードの右下にパワーを表示します。ライバーは7色から複数の色を設定でき、レベルの下から左端に沿って鮮やかな色帯を縦に表示します。画像カードも登録画面から種別と色を設定できます。チャンネルカードにレベルはありません。未設定の項目は表示しません。カード登録の一覧にはユーザーが追加したカードだけを12種類ずつ表示し、検索・種別の絞り込みと「編集」から変更できます。標準カードはデッキ管理のカード一覧から使えます。「デッキ管理」の専用ページで名前付きのデッキを複数保存できます。左にカードの詳細、中央にチャンネルとデッキ、右に追加用カード一覧を表示します。保存は盤面を変更せず、編集画面は開いたままです。盤面の「デッキを選ぶ」から保存デッキを山札とチャンネルへ反映してください。カード登録は両ページで共有します。「画像出力」では、カード画像・名前・ID・枚数を1枚のPNGにまとめます。「TXT出力」でデッキ名・チャンネル・カードのID・名前・枚数・並び順をテキストに保存できます。「TXT読込」で確認後、新しいデッキとして編集できます。標準カード以外を使う場合は、先にそのカードを登録してください。チャンネルの選択肢にはチャンネルカードだけを表示し、山札用のカード一覧には含めません。名前・ID検索、種別・クラスの絞り込み、並べ替えができ、ページ移動後も入力した枚数を保持します。中央のデッキ欄には編集中のカードと枚数を表示し、枚数を直接変更できます。その下には色別枚数と「レベル分布（コストカーブ）」を表示します。レベルごとにカードの枚数を集計し、未設定は別に表示します。チャンネルは含めず、追加・削除・枚数入力に合わせて更新します。編集画面でブラウザの戻るを押すとデッキ一覧へ戻り、未保存なら保存・破棄・編集に戻るを選べます。チャンネルに指定したカードは山札に含めず、手札などから移すこともできません。山札を作り、操作するプレイヤーの下にある「山札と手札」で、プレイヤーごとの「枚引く」から手札を用意します。この欄は選択・効果・履歴タブでも表示します。ターンを進める・元に戻す・やり直す・相手の表示切り替えは「基本操作」にあります。「上から確認」もプレイヤーごとに枚数を指定できます。盤面操作のプレイヤーごとの山札シャッフルで、指定した側の山札を並べ替えます。フィールドのライバーは右クリックでも、その1枚の縦横を切り替えられます。画像は長辺1200px以下に変換します。CSVの見出しはID・カード名・種別・クラス・レベル・パワー・色・タグ・限定・アイリスワン・効果の11項目です。アイリスワンはT、それ以外はFで指定します。デッキ一覧画像の自動切り出しと文字認識は入っていません。</p><h3>盤面を操作する</h3><p>カードをクリックして選択し、ゾーンへドラッグするか、左の「選択」タブから移動します。「選択」と「履歴」の間の「効果」タブでは、選択したカードの効果を読めます。開いたまま別のカードを選ぶと表示が切り替わります。余白からマウスをドラッグすると、盤面や一覧のカードを囲んで範囲選択できます。余白をクリックすると選択を解除し、選択が0枚になると基本操作に戻ります。未選択のカードをそのままドラッグして移動した場合は、移動後も未選択のままです。<kbd>Shift</kbd>＋クリックで同じ場所の連続したカードを選択でき、選択済みのカードは選択を解除します。<kbd>Ctrl</kbd>／<kbd>Cmd</kbd>＋クリックは1枚ずつ追加・解除します。フィールド・手札などのカードや山札・ログの一覧内のカードは、ダブルクリックで内容を拡大確認します。盤面の山札・ログはダブルクリックすると一覧を開きます。山は先頭が一番上です。手札やフィールドなど、別のゾーンから盤面の山札へドラッグすると、山札の一番上に戻ります。カードを同じゾーン内でドラッグすると、離した位置に並べ替えます。同じ位置に戻したときは履歴やリプレイの操作数には加えません。山札の一覧ではドラッグか位置番号の入力で順番を変更できます。一覧や上から確認のカードをダイアログの外へドラッグすると、そのプレイヤーの手札に戻ります。ステージの下の一覧にはステージ本体も表示し、一緒に選択・移動できます。一覧や上から確認でカードの内容を開いたときは、画面上部の戻るボタンで元の画面に戻れます。横向きはカード内の回転表示と「横」表示で確認できます。セットへの移動は初期設定で裏向きになります。セット・ステージは各1枚までです。2枚目を置くと、元のカードを表向き・縦向きでログへ送ります。ログは最後に送ったカードが先頭です。PCでは手札・フィールド・山札・セット・チャンネル・ステージ・ログの見出しをカードの左側に置き、縦方向を詰めています。セット・チャンネル・ステージ・ログは同じ高さに揃えています。手札・山札・ログの枚数は見出しの下に表示し、フィールドとカラーラインの枚数は表示しません。プレイヤーのカウンターは盤面の枠外の右にA・＋・数値・−・B・＋・数値・−の順で縦1列に表示します。自分側は山札・ログの右、相手の全フィールドではカラーラインの右に置き、−／＋で増減できます。通常カードはチャンネル欄へドラッグするか、移動先の「チャンネルの下」で重ねられます。「下 ○枚」で一覧を開き、各カードの「ログへ」で1枚ずつ取り除けます。チャンネルを先に設定してください。カラーラインは上から順番に並びます。基本操作の「カラーカードの初期化」で、両側のカラーカードを裏向きで戻せます。「カラーカードのシャッフル」は、両者のカラーライン上にあるカラーカードの順番を、それぞれランダムに並べ替えます。表裏やにじエリアのカードはそのままで、「元に戻す」で取り消せます。以前の保存データにある旧ゾーンは削除し、中の通常カードをログへ移します。</p><h3>山札を調べる</h3><p>「上から確認」は、指定枚数を見せるだけで山札の順序を変えません。確認したカードを山札の下や別のゾーンへ移すと、そのカードを確認一覧から外します。表示枚数は減り、未確認のカードを追加で見せません。「山札の一覧」はPCでは50枚ずつ、スマートフォンでは24枚ずつ表示し、ページを移っても選択を保持します。一覧のカードを選択し、「自分／相手 の 手札／フィールド／フィールド（横）／セット／ステージ／ログ／チャンネルの下」から送り先を選んで「移動」を押します。「山札の下へ」も使えます。ログからは「ログ」を除く同じ移動先と、「山札の下へ」「山札の上へ」を使えます。チャンネルの下の一覧・詳細からも手札やフィールドなどへ移せますが、同じチャンネルの下への移動は選択肢に含めません。手札へ移すと表向き・縦向きになります。「自分／相手」は操作側を基準にし、山札の上下へのボタンは元のプレイヤーの山札へ戻します。ダブルクリックでめくって確認した画面でも同じ操作ができます。盤面の山札を選ぶと、枚数を指定してドロー・上から確認・上からログへ移動できます。複数枚は選んだ順に並びます。</p><h3>手動のまま残す部分</h3><p>コスト支払い、発動条件、効果の適用、処理順序、構築条件、通常カードの初期配置、ターン開始時処理、勝敗は自動判定しません。7色のカラーカードの初期配置と、デッキ編集で指定したチャンネル1枚を用意します。フェイズのボタンも表示だけを変更します。引き直しは確認表示を挟まず実行し、チャンネルとカラーカードを残して通常カードを山札に集めます。「元に戻す」で取り消せます。「フィールドをすべて縦向きにする」はフィールド内だけに適用します。「次へ」はターン表示を進め、フェイズをスタートに戻します。操作側は切り替えません。ライバーを選ぶとパワーを変更でき、同名の別カードには影響しません。「元のパワーに戻す」で登録値に戻せます。変更したパワー・カード上のカウンター・一時メモは通常の移動では残り、引き直しと初期盤面への復帰でリセットします。手札や山へ移すと縦向きになります。必要に応じてプレイヤーが状態を修正してください。</p><h3>一人回しと相手フィールド</h3><p>初期状態では自分の盤面と、相手のカラーライン・にじエリアを表示します。両側に赤・橙・黄・緑・青・藍・紫を各1枚、裏向きで用意します。カラーカードを選び、同じボタンで「表にする／裏にする」を切り替えられます。カラーライン上のカラーカードは、ダブルクリック・右クリックでもその1枚の表裏を切り替えられます。「同じ色のにじエリアへ」で移動できます。にじエリア全体へのドラッグでも、同じ色の位置に表向きで置けます。空いた色の位置を詰めず、Rを最背面・Vを最前面に重ねます。「次へ」は自分のターン表示を進め、ドローなどの自動処理は行いません。基本操作の「相手の全フィールドを表示」を押すと、1台のPCで両方を操作できます。相手の全フィールドを表示しても「次へ」で操作側は変わりません。操作側は左側のプレイヤーボタンで切り替えます。相手をカラーだけの表示にすると、自分のターン操作に戻ります。相手のカラーライン・にじエリアは引き続き操作でき、他の相手カード・デッキ・カウンターも保持します。表示設定もJSON保存とブラウザ内保存に含めます。</p><p>相手を表示中は通常、操作側の手札だけを見せます。「両方の手札を表示する」で両方を見られます。一覧や拡大から相手の非公開カードも確認できるため、対戦相手から情報を保護する機能ではありません。通信対戦やCPU対戦は入っていません。</p><h3>初期盤面に戻す</h3><p>基本操作の「初期盤面に戻す」で、両側の山札とチャンネルを登録済みのデッキ設定から作り直し、7色をそれぞれのカラーラインに裏向きで戻します。手札・フィールド・セット・ステージ・ログ・にじエリアを空にし、カードのメモとカウンター、プレイヤーのカウンターもリセットします。ターン1のスタートフェイズに戻ります。カード登録、デッキ設定、相手の表示設定は残ります。手札はドローや引き直しで用意してください。「元に戻す」で直前の盤面に戻せます。</p><h3>リプレイを記録する</h3><p>盤面上部の「記録開始」を押して操作し、「記録終了」で完了します。最初の盤面と、その後のカード移動・表裏・縦横・カウンター・ターンなどを記録します。「再生」では一時停止、前後の操作への移動、再生位置を調整できます。「1ステップ」で操作ごとの時間を0.5〜5秒から選べます（初期値1.0秒）。実際の操作時間に関係なく、一定の間隔で進みます。再生中にフェイズが変わると、移動先のフェイズ名を自動でカットイン表示します。通常操作中や記録中には表示しません。山札の「上から確認」「すべて見る」や拡大確認も記録し、再生時にはその時に見たカードを、盤面に重なるカットインで表示します。カードの上に順番、下に名前を表示します。移動後も未確認のカードを追加で見せません。以前のリプレイも再生できますが、記録していなかった確認場面は表示できません。「操作に戻る」で再生前の盤面に戻ります。「リプレイ保存」ではユーザーが追加したカード情報・画像だけを含むJSONを保存し、標準カードはCSVから復元します。「リプレイ読込」で再生できます。通常のJSON保存と自動保存にもリプレイを含めます。1つの記録は${REPLAY_MAX_OPERATIONS}操作・100MBまでです。山札の確認と確認終了も操作数に含みます。画面動画・音声の録画ではなく、盤面操作の再現です。記録し直す前に、残すリプレイを保存してください。</p><h3>テキストカットイン</h3><p>記録中の「テキストカットイン」で、好きな文章を1ステップとして挟めます。記録後も再生位置を選び、「テキストを挿入」でその直後に追加できます。最初の盤面を選ぶと最初の操作の前に挿入します。文章は300文字まで、改行も可能です。テキストの場面では文章の編集と削除ができます。表示時間は「1ステップ」の設定に従い、最後のステップでは停止して表示を残します。カットインの「閉じる」は表示だけを隠し、記録の内容は残します。編集結果も自動保存・JSON保存に含めます。</p><h3>保存と巻き戻し</h3><p>ブラウザ内に自動保存を試みますが、ファイルの移動、別のブラウザ、保存領域の削除や制限によって復元できないことがあります。「JSON保存」でユーザーが追加したカード情報・画像と、デッキ・盤面・メモを保存できます。標準カードの情報は含めず、読込時にCSVから復元します。標準カードに加えた編集や画像もJSONには含めません。「読込」はそのファイルを復元します。履歴欄の「履歴を初期化」で、盤面を保ったまま履歴だけを消せます。元に戻す・やり直すは現在の起動中の直近80操作までです。操作ログは保存しますが、JSON読込後の履歴再生や巻き戻しには対応していません。</p><section class="mobile-only" style="flex-direction:column"><h3>スマートフォンの操作</h3><p>画面下の「基本操作」「選択」「効果」「履歴」で操作欄を開き、「盤面」で戻ります。カードをタップしてから「選択」を開くと、移動や表裏の変更、内容の確認ができます。「複数選択」をオンにするとカードをまとめて選べます。山札・ログの「一覧」からも、1枚を選んで「内容を確認」を開けます。カードが多いゾーンは横にスワイプできます。</p></section><h3>キー操作</h3><p><kbd>D</kbd> ドロー、<kbd>R</kbd> 向きを変更、<kbd>F</kbd> 表裏反転、<kbd>Ctrl</kbd>＋<kbd>Z</kbd> 元に戻す、<kbd>Ctrl</kbd>＋<kbd>X</kbd> やり直す、<kbd>Ctrl</kbd>＋<kbd>S</kbd> JSON保存。入力中やダイアログを開いている間は、盤面のキー操作を止めます。</p><h3>オフライン動作</h3><p>ローカルではフォルダ内のlaunch.batから起動してください。PC内のサーバーを経由して開き、default-cards.csvから標準カードを自動で読み込みます。CSVの取得以外にアプリから通信することはなく、データ保存・画像変換は端末内で行います。アカウントや外部APIは不要です。HTMLファイルを直接開いた以前の保存データは、その画面からJSON保存して、起動後の画面で読み込んでください。公式のカード画像やイラストは同梱していません。</p></div>`, "help")
}
function checkState(candidate, images, deep = false) {
    const object = value => value !== null && typeof value === "object" && !Array.isArray(value)
    const safeId = value => typeof value === "string" && /^[A-Za-z0-9_]{1,90}$/.test(value) && !["__proto__", "constructor", "prototype"].includes(value)
    const text = (value, maximum) => typeof value === "string" && value.length <= maximum
    const number = (value, minimum, maximum) => Number.isInteger(value) && value >= minimum && value <= maximum
    const require = (condition, message) => {if (!condition) throw new Error(message)}
    require(object(candidate) && candidate.version === 1, "Unsupported state format.")
    require(candidate.layoutVersion === undefined || candidate.layoutVersion === 2, "Unsupported layout format.")
    require(candidate.colorSetupVersion === undefined || candidate.colorSetupVersion === 1, "Unsupported color setup format.")
    require(candidate.rulesVersion === undefined || candidate.rulesVersion === 1, "Unsupported rules format.")
    require(candidate.rulesVersion !== 1 || candidate.layoutVersion === 2, "Current rules require the playmat layout.")
    require(candidate.colorSetupVersion !== 1 || candidate.layoutVersion === 2, "Color setup requires the playmat layout.")
    require(candidate.phase === undefined || number(candidate.phase, 0, 4), "Invalid phase.")
    require(candidate.showOpponent === undefined || typeof candidate.showOpponent === "boolean", "Invalid opponent display setting.")
    require(playerIds.includes(candidate.active) && number(candidate.turn, 1, 999999), "Invalid player or turn.")
    require(Array.isArray(candidate.zones) && candidate.zones.length >= 3 && candidate.zones.length <= (candidate.colorSetupVersion === 1 ? 53 : 40), "Invalid zone list.")
    const zoneIds = new Set()
    for (const zone of candidate.zones) {
        require(object(zone) && safeId(zone.id) && !zoneIds.has(zone.id), "Invalid zone ID.")
        require(text(zone.label, 80) && zone.label.length > 0 && ["row", "pile", "hand"].includes(zone.mode) && typeof zone.hidden === "boolean", "Invalid zone settings.")
        require(zone.mode !== "hand" || zone.id === "hand", "Only the hand zone may use hand mode.")
        zoneIds.add(zone.id)
    }
    require(["deck", "hand", "discard"].every(id => zoneIds.has(id)), "Required zones are missing.")
    if (candidate.layoutVersion === 2) require(defaultZones().filter(zone => !Object.hasOwn(underCardParents, zone.id)).every(zone => zoneIds.has(zone.id)), "Playmat zones are missing.")
    require(candidate.zones.find(zone => zone.id === "deck").mode === "pile" && candidate.zones.find(zone => zone.id === "hand").mode === "hand", "Invalid deck or hand mode.")
    require(object(images) && Object.keys(images).length <= 1000, "Invalid image collection.")
    if (deep) {
        let total = 0
        for (const [id, value] of Object.entries(images)) {
            require(safeId(id) && typeof value === "string" && value.length <= 4000000, "Invalid image asset.")
            require(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value), "Only embedded raster images are supported.")
            total += value.length
        }
        require(total <= 90000000, "Image collection exceeds the file limit.")
    }
    require(object(candidate.catalog) && Object.keys(candidate.catalog).length <= 507, "Invalid card catalog.")
    require(Object.values(candidate.catalog).filter(item => !isColorDefinition(item)).length <= 500, "Card catalog exceeds 500 regular definitions.")
    const definedColors = new Set()
    for (const [id, item] of Object.entries(candidate.catalog)) {
        require(safeId(id) && object(item) && text(item.name, 200) && item.name.length > 0 && text(item.text, 10000) && typeof item.asset === "string", "Invalid card definition.")
        require(item.asset === "" || (safeId(item.asset) && Object.hasOwn(images, item.asset)), "A card image is missing.")
        require(item.kind === undefined || item.kind === "color", "Invalid card kind.")
        require(item.cost === undefined || item.cost === null || number(item.cost, 0, 999), "Invalid card level.")
        require(item.className === undefined || text(item.className, 40), "Invalid card class.")
        require(item.cardType === undefined || (typeof item.cardType === "string" && Object.hasOwn(textCardTypes, item.cardType)), "Invalid card type.")
        require(item.isLiver === undefined || typeof item.isLiver === "boolean", "Invalid liver card setting.")
        require(item.power === undefined || item.power === null || number(item.power, 0, 999999), "Invalid card power.")
        require(item.colors === undefined || (Array.isArray(item.colors) && item.colors.length <= 7 && item.colors.every(color => nijiColors.includes(color)) && new Set(item.colors).size === item.colors.length), "Invalid liver card colors.")
        require(item.tags === undefined || validCardTags(item.tags), "Invalid card tags.")
        require(item.restriction === undefined || validCardRestriction(item.restriction), "Invalid card restriction.")
        require(item.irisOne === undefined || typeof item.irisOne === "boolean", "Invalid Iris One setting.")
        require(item.sourceCardKey === undefined || (typeof item.sourceCardKey === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(item.sourceCardKey) && !["__proto__", "constructor", "prototype"].includes(item.sourceCardKey)), "Invalid source card key.")
        if (isColorDefinition(item)) {
            require(["cost", "className", "cardType", "isLiver", "power", "colors", "tags", "restriction", "irisOne", "sourceCardKey"].every(key => item[key] === undefined), "Color cards cannot define text card details.")
            require(nijiColors.includes(item.color) && !definedColors.has(item.color), "Invalid or duplicate color definition.")
            definedColors.add(item.color)
        } else require(item.color === undefined, "Only color cards may define a color.")
    }
    if (candidate.channelDefinitions !== undefined) {
        require(object(candidate.channelDefinitions) && Object.keys(candidate.channelDefinitions).length === 2, "Invalid channel configuration.")
        for (const player of playerIds) {
            const id = candidate.channelDefinitions[player]
            require(id === "" || (safeId(id) && Object.hasOwn(candidate.catalog, id) && !isColorDefinition(candidate.catalog[id])), "Invalid channel definition.")
        }
    }
    require(object(candidate.cards) && Object.keys(candidate.cards).length <= 1016, "Invalid card instances.")
    const ownedColors = new Set()
    let regularCardCount = 0
    for (const [id, card] of Object.entries(candidate.cards)) {
        require(safeId(id) && object(card) && safeId(card.definition) && Object.hasOwn(candidate.catalog, card.definition), "Invalid card reference.")
        require(typeof card.faceDown === "boolean" && typeof card.rotated === "boolean" && number(card.counter, -99999, 99999) && text(card.note, 2000), "Invalid card state.")
        require(card.powerOverride === undefined || card.powerOverride === null || number(card.powerOverride, 0, 999999), "Invalid card power override.")
        if (isColorDefinition(candidate.catalog[card.definition])) {
            require(card.powerOverride === undefined, "Color cards cannot override power.")
            const key = `${card.colorOwner}_${candidate.catalog[card.definition].color}`
            require(playerIds.includes(card.colorOwner) && !ownedColors.has(key), "Invalid or duplicate color card owner.")
            ownedColors.add(key)
        } else {
            require(card.colorOwner === undefined, "Only color cards may define a color owner.")
            regularCardCount += 1
        }
    }
    require(regularCardCount <= 1002, "Card instances exceed 1000 regular cards and two channels.")
    if (candidate.colorSetupVersion === 1) require(ownedColors.size === 14, "Each player needs all seven color cards.")
    require(object(candidate.players) && object(candidate.locations) && object(candidate.decklists), "Missing player data.")
    const located = new Set()
    for (const player of playerIds) {
        const data = candidate.players[player]
        require(object(data) && text(data.name, 60) && data.name.length > 0 && Array.isArray(data.meters) && data.meters.length === 2, "Invalid player settings.")
        for (const meter of data.meters) require(object(meter) && text(meter.label, 50) && number(meter.value, -99999, 99999), "Invalid player counter.")
        require(object(candidate.locations[player]) && Object.keys(candidate.locations[player]).length === zoneIds.size, "Invalid zone contents.")
        for (const zone of candidate.zones) {
            const ids = candidate.locations[player][zone.id]
            require(Array.isArray(ids) && ids.length <= 1016, "Invalid zone cards.")
            require(candidate.rulesVersion !== 1 || !["set", "stage", "channel"].includes(zone.id) || ids.length <= 1, "Set, stage, and channel each hold at most one card.")
            for (const id of ids) {
                require(safeId(id) && Object.hasOwn(candidate.cards, id) && !located.has(id), "A card is duplicated or missing.")
                if (Object.hasOwn(underCardParents, zone.id)) require(candidate.locations[player][underCardParents[zone.id]].length === 1 && !isColorDefinition(candidate.catalog[candidate.cards[id].definition]) && textCardType(candidate.catalog[candidate.cards[id].definition]) !== "channel", "Invalid card under a channel or stage.")
                located.add(id)
            }
        }
        require(Array.isArray(candidate.decklists[player]) && candidate.decklists[player].length <= 500, "Invalid deck definition.")
        const definitions = new Set()
        let count = 0
        for (const item of candidate.decklists[player]) {
            require(object(item) && safeId(item.definition) && Object.hasOwn(candidate.catalog, item.definition) && !definitions.has(item.definition) && number(item.count, 1, 500), "Invalid deck entry.")
            require(!isColorDefinition(candidate.catalog[item.definition]), "Color cards cannot enter a deck list.")
            count += item.count
            definitions.add(item.definition)
        }
        require(count <= 500, "Deck exceeds 500 cards.")
    }
    require(located.size === Object.keys(candidate.cards).length, "A card has no zone.")
    require(Array.isArray(candidate.log) && candidate.log.length <= 200, "Invalid action log.")
    for (const entry of candidate.log) require(object(entry) && text(entry.time, 40) && Number.isFinite(Date.parse(entry.time)) && text(entry.label, 300), "Invalid log entry.")
    return true
}
function buildRecord(replayRecord = replay.data) {
    const live = replay.mode === "replay" ? replay.manual : {state, assets}
    const includedAssets = {...(replayRecord?.assets || {})}
    for (const item of Object.values(live.state.catalog)) if (item.asset) includedAssets[item.asset] = live.assets[item.asset]
    const record = {format: "nijinana-manual-table", formatVersion: 1, savedAt: new Date().toISOString(), state: copy(live.state), assets: includedAssets}
    if (replayRecord) {
        const {assets: recordedAssets, ...recorded} = replayRecord
        record.replay = copy(recorded)
    }
    record.savedDecks = copy(savedDecks)
    return record
}
function validateRecord(record) {
    if (!record || record.format !== "nijinana-manual-table" || record.formatVersion !== 1) throw new Error("This is not a supported playtable file.")
    if (new Blob([JSON.stringify(record)]).size > 100000000) throw new Error("盤面とリプレイを含む保存データは100MBまでです。")
    checkState(record.state, record.assets, true)
    if (record.replay !== undefined) validateReplayRecord({...record.replay, assets: record.assets})
    if (record.savedDecks !== undefined) validateSavedDecks(record.savedDecks, record.state.catalog)
}
async function saveJSON() {
    try {
        const legacyBackup = typeof localDeckFile !== "undefined" && localDeckFile && bundledDefinitionsCache === null
        if (!legacyBackup && bundledDefinitionsCache === null) await loadBundledCardDefinitions()
        const fullRecord = buildRecord()
        if (legacyBackup) validateRecord(fullRecord)
        const record = legacyBackup ? fullRecord : compactJsonRecord(fullRecord)
        const blob = new Blob([JSON.stringify(record)], {type: "application/json"})
        const anchor = document.createElement("a")
        const url = URL.createObjectURL(blob)
        anchor.href = url
        anchor.download = `nijinana_${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.json`
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 15000)
        notify("JSONファイルを書き出しました。ブラウザの保存先を確認してください。")
    } catch (error) {
        console.error("Export failed", error)
        notify(`保存できませんでした。${error.message}`, true)
    }
}
async function readStateFile(file) {
    if (!file) return
    if (!storageReady && !(storageFailed && appPage === "board")) return notify("保存領域の準備が終わってから読み込んでください。", true)
    if (replay.recording || replay.mode !== "manual") return notify("記録・再生を終了してから盤面を読み込んでください。")
    const replayEpoch = replay.epoch
    let previousRecord = null
    try {
        if (file.size > 100000000) throw new Error("File exceeds 100 MB.")
        const serialized = JSON.parse(await file.text())
        if (serialized?.formatVersion === 2 && bundledDefinitionsCache === null) await loadBundledCardDefinitions()
        const record = expandJsonRecord(serialized)
        if (replayEpoch !== replay.epoch || replay.recording || replay.mode !== "manual") throw new Error("操作状態が変わったため、読み込みを中止しました。")
        if (!confirm(appPage === "deck" ? "カード登録・保存デッキをファイルから復元します。現在の盤面と盤面で使用中の登録カードは保持します。続けますか？" : "カード登録・保存デッキ・盤面をファイルの内容に置き換えます。続けますか？")) return
        if (appPage === "deck" && !(await confirmDeckManagerLeave())) return
        if (storageReady) await flushStorageSave()
        previousRecord = buildRecord()
        const restoredState = upgradeLayout(copy(record.state))
        if (bundledDefinitionsCache !== null) addBundledCardsToState(restoredState)
        checkState(restoredState, record.assets, true)
        state = restoredState
        assets = copy(record.assets)
        restoreReplayFromBoard(record)
        const importedDecks = record.savedDecks ?? playerIds.filter(player => state.decklists[player].length || state.channelDefinitions[player]).map(player => {
            const now = new Date().toISOString()
            return {id: uid("deck"), name: `${state.players[player].name}のデッキ`, list: copy(state.decklists[player]).filter(entry => isDeckMainDefinition(entry.definition)), channelDefinition: isDeckChannelDefinition(state.channelDefinitions[player]) ? state.channelDefinitions[player] : "", createdAt: now, updatedAt: now}
        })
        if (storageReady) await replaceNamedDecks(importedDecks)
        else {validateSavedDecks(importedDecks, state.catalog); savedDecks = copy(importedDecks)}
        previousRecord = null
        undoStack = []
        redoStack = []
        ui.selection.clear()
        ui.tab = "operation"
        ui.movePlayer = state.active
        ui.touched = true
        resetDeckManagerAfterImport()
        closeModal(false)
        render()
        notify("カード登録・保存デッキを復元しました。")
    } catch (error) {
        if (previousRecord) {
            state = copy(previousRecord.state)
            assets = copy(previousRecord.assets)
            restoreReplayFromBoard(previousRecord)
            render()
        }
        console.error("Import failed", error)
        notify(`読み込めませんでした。${error.message}`, true)
    }
}
function imageData(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error("Image file could not be read."))
        reader.onload = () => {
            const image = new Image()
            image.onerror = () => reject(new Error("Image could not be decoded."))
            image.onload = () => {
                if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 80000000) return reject(new Error("Invalid image dimensions."))
                const ratio = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
                const canvas = document.createElement("canvas")
                canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
                canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
                const context = canvas.getContext("2d")
                context.fillStyle = "#ffffff"
                context.fillRect(0, 0, canvas.width, canvas.height)
                context.drawImage(image, 0, 0, canvas.width, canvas.height)
                resolve(canvas.toDataURL("image/jpeg", 0.92))
            }
            image.src = reader.result
        }
        reader.readAsDataURL(file)
    })
}
async function importImages(files) {
    if (replay.mode !== "manual") return
    const replayEpoch = replay.epoch
    if (!files.length) return
    const valid = [...files]
    if (valid.length > 80 || valid.length + Object.values(state.catalog).filter(item => !isColorDefinition(item)).length > 500) return notify("画像は一度に80枚、登録合計500種類までです。", true)
    if (valid.some(file => !["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10000000)) return notify("PNG・JPEG・WebPの各10MB以下の画像を選んでください。", true)
    notify("端末内で画像を変換しています。")
    try {
        const prepared = []
        for (const file of valid) prepared.push({name: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "カード", data: await imageData(file)})
        if (replayEpoch !== replay.epoch || replay.mode !== "manual") throw new Error("操作状態が変わったため、画像の登録を中止しました。")
        const usedAssets = new Set(Object.values(state.catalog).map(item => item.asset).filter(Boolean))
        const total = [...usedAssets].reduce((sum, id) => sum + assets[id].length, 0) + prepared.reduce((sum, item) => sum + item.data.length, 0)
        if (total > 80000000) throw new Error("Image collection exceeds the safe export limit.")
        const success = transact(`${prepared.length}種類のカード画像を登録`, () => {
            for (const item of prepared) {
                const assetId = uid("image")
                assets[assetId] = item.data
                state.catalog[uid("definition")] = {name: item.name, text: "", asset: assetId}
            }
        })
        if (!success) return
        if (modalKind === "catalog") showCatalog()
        notify(`${prepared.length}種類の画像を登録しました。デッキ編集で枚数を指定してください。`)
    } catch (error) {
        console.error("Image import failed", error)
        notify(`画像を読み込めませんでした。${error.message}`, true)
    }
}
function operateSelection(kind) {
    const ids = selectedIds().filter(id => kind !== "rotate" || where(id)?.zone !== "hand")
    if (!ids.length) return notify("カードを選択してください。")
    const label = kind === "rotate" ? "選択したカードの向きを変更" : "選択したカードの表裏を反転"
    transact(label, () => {
        for (const id of ids) {
            if (kind === "rotate") state.cards[id].rotated = !state.cards[id].rotated
            else state.cards[id].faceDown = !state.cards[id].faceDown
        }
    })
}
function handleFieldCardContextMenu(event) {
    if (replay.mode === "replay") return
    const element = event.target.closest("[data-card-id]")
    const id = element?.dataset.cardId
    if (!id || !Object.hasOwn(state.cards, id)) return
    const place = where(id)
    if (place?.zone === "colorline" && colorForCard(id)) {
        event.preventDefault()
        transact("カラーカードの表裏を反転", () => {state.cards[id].faceDown = !state.cards[id].faceDown})
        return
    }
    if (place?.zone !== "field") return
    const item = definition(id)
    if (isColorDefinition(item) || textCardType(item) !== "liver") return
    event.preventDefault()
    transact("フィールドのライバーの向きを変更", () => {state.cards[id].rotated = !state.cards[id].rotated})
}
function operateColors(action) {
    const ids = selectedIds().filter(id => colorForCard(id))
    if (!ids.length) return notify("カラーカードを選択してください。")
    const label = action === "color-reveal" ? "カラーカードを表にする" : action === "color-to-niji" ? "カラーカードを同じ色のにじエリアへ移動" : ids.every(id => where(id).zone === "colorline") ? "カラーカードを裏にする" : "カラーカードを裏向きでカラーラインへ戻す"
    transact(label, () => {
        for (const id of ids) {
            const player = state.cards[id].colorOwner || where(id).player
            const staysOnLine = action === "color-to-line" && where(id).zone === "colorline"
            if (action !== "color-reveal" && !staysOnLine) moveRaw([id], player, action === "color-to-niji" ? `niji_${colorForCard(id).toLowerCase()}` : "colorline")
            state.cards[id].faceDown = action === "color-to-line"
        }
    })
}
async function goToDeckManager() {
    try {
        if (storageReady) await flushStorageSave()
        await waitLocalDeckTransfer()
        window.location.href = appDeckManagerURL()
    } catch (error) {notify(`保存できなかったため、ページの移動を中止しました。${error.message}`, true)}
}
function handleAction(button) {
    if (appPage === "deck" && ((deckManagerPendingLeave && !button.dataset.action.startsWith("manager-leave-") && button.dataset.action !== "close-modal") || (deckManager.saving && !button.dataset.action.startsWith("manager-leave-")))) return
    const action = button.dataset.action
    if (!storageReady && !storageFailed && !["help", "close-modal"].includes(action)) {notify("保存データを読み込み中です。少しお待ちください。"); return}
    if (handleDeckManagerAction(action, button)) return
    if (action === "mobile-close") {setMobilePanel(false); return}
    if (action === "replay-record") {
        if (replay.data) openModal("新しい記録を開始", `<p>現在のリプレイを新しい記録に置き換えます。残す場合は先に保存してください。</p><div class="modal-footer"><button data-action="replay-save">リプレイ保存</button><button data-action="close-modal">キャンセル</button><button data-action="replay-record-confirm" class="primary">新しく記録する</button></div>`, "replay-confirm")
        else startReplayRecording()
        return
    }
    if (action === "replay-record-confirm") {startReplayRecording(); return}
    if (action === "replay-stop-recording") {stopReplayRecording(); return}
    if (action === "replay-enter") {if (enterReplay()) toggleReplayPlayback(); return}
    if (action === "replay-play-pause") {toggleReplayPlayback(); return}
    if (action === "replay-prev") {seekReplay(replay.index - 1); return}
    if (action === "replay-next") {seekReplay(replay.index + 1); return}
    if (action === "replay-exit") {leaveReplay(); return}
    if (action === "replay-save") {saveReplay(); return}
    if (action === "replay-load") {byId("replayPicker").click(); return}
    if (action === "replay-add-cutin") {openReplayCutInEditor(); return}
    if (action === "replay-edit-cutin") {openReplayCutInEditor(true); return}
    if (action === "replay-save-cutin") {saveReplayCutInFromEditor(); return}
    if (action === "replay-delete-cutin") {deleteReplayTextCutIn(); return}
    if (action === "replay-dismiss-cutin") {dismissReplayCutIn(); return}
    if (handleReplayInspectionAction(action, button)) return
    if (replay.mode === "replay" && !["save", "help", "close-modal"].includes(action)) return
    if (action === "mobile-panel") {setMobilePanel(true, button.dataset.tab); return}
    if (action === "mobile-multiple") {
        if (!mobileViewport?.matches) return
        mobileUi.multiple = !mobileUi.multiple
        renderSideContent()
        if (mobileUi.multiple) setMobilePanel(false)
        return
    }
    if (handleCatalogAction(action, button) || handleDeckEditorAction(action, button) || handleInspectorAction(action, button)) return
    if (action === "catalog") showCatalog()
    else if (action === "deck-editor") showSavedDeckSelector(button.dataset.player || state.active)
    else if (action === "settings") showSettings()
    else if (action === "help") showHelp()
    else if (action === "close-modal") closeModal()
    else if (action === "preview-return") returnToInspector()
    else if (action === "save") saveJSON()
    else if (action === "load") byId("statePicker").click()
    else if (action === "pick-images") byId("imagePicker").click()
    else if (action === "add-text-card") addTextCard()
    else if (action === "demo") demo()
    else if (["color-reveal", "color-to-niji", "color-to-line"].includes(action)) operateColors(action)
    else if (action === "reset-colors") {
        transact("両側のカラーカードを初期化", () => {
            for (const player of playerIds) resetColorCards(player)
        })
    }
    else if (action === "draw") {
        const player = button.dataset.player || state.active
        if (playerIds.includes(player)) draw(player)
    }
    else if (action === "shuffle") {
        const player = button.dataset.player || state.active
        if (playerIds.includes(player)) shuffleDeck(player)
    }
    else if (action === "shuffle-colors") shuffleColorCards()
    else if (action === "ready") readyField()
    else if (action === "reset-board") resetBoard()
    else if (action === "redeal") redeal()
    else if (action === "undo") undo()
    else if (action === "redo") redo()
    else if (action === "clear-history") clearHistory()
    else if (action === "peek") {
        const player = button.dataset.player || state.active
        if (playerIds.includes(player)) inspectZone(player, "deck", playerDeckCount(player, "peekCount"))
    }
    else if (action === "inspect") inspectZone(button.dataset.player, button.dataset.zone)
    else if (action === "tab") {ui.tab = button.dataset.tab
        render()
    }
    else if (action === "active") {
        if (!visiblePlayerIds().includes(button.dataset.player)) return
        state.active = button.dataset.player
        ui.movePlayer = state.active
        ui.selection.clear()
        ui.touched = true
        captureReplayFrame("操作するプレイヤーを変更")
        render()
        scheduleSave()
    }
    else if (action === "toggle-opponent") transact(state.showOpponent ? "相手はカラーだけ表示" : "相手の全フィールドを表示", () => {
        state.showOpponent = !state.showOpponent
        ui.selection.clear()
        normalizePlayerView()
        ui.movePlayer = state.active
    })
    else if (action === "phase") transact(`${phases[integer(button.dataset.phase, 0, 4)]}フェイズを表示`, () => {
        state.phase = integer(button.dataset.phase, 0, 4)
    })
    else if (action === "next-turn") transact("ターン表示を進める", () => {
        state.turn += 1
        state.phase = 0
        ui.selection.clear()
    })
    else if (action === "clear-selection") {ui.selection.clear()
        render()
    }
    else if (action === "rotate" || action === "flip") operateSelection(action)
    else if (action === "set-selected-power") setSelectedPower(byId("selectedPower")?.value)
    else if (action === "reset-selected-power") setSelectedPower(null)
    else if (action === "preview-selected") {
        const id = selectedIds()[0]
        if (id) preview(id)
    }
    else if (action === "move-selected") moveCards(selectedIds(), ui.movePlayer, ui.moveZone, ui.position)
    else if (action === "pile-move") {
        const controls = button.closest(".pile-move-controls")
        if (!controls) return
        const shortcut = button.dataset.pilePosition
        movePileSelection(controls.dataset.sourceZone, shortcut ? "deck" : controls.querySelector("select[data-pile-destination]").value, shortcut ? "source" : controls.querySelector("select[data-pile-side]").value, controls.dataset.sourceCard, shortcut || "last")
    }
    else if (action === "under-card-remove") {
        movePileSelection(button.dataset.sourceZone, "discard", "source", button.dataset.sourceCard)
    }
    else if (action === "deck-move") {
        const destination = byId("deckMoveDestination").value
        const position = byId("deckMovePosition").value === "first" ? "first" : "last"
        moveDeckSelection(destination === "field-rotated" ? "field" : destination, destination === "field-rotated", button.dataset.sourceCard, position)
    }
    else if (action === "inspect-reorder" && modalKind === "zone" && inspectContext?.zone === "deck" && inspectContext.limit === null) {
        const player = inspectContext.player
        const deck = state.locations[player].deck
        const moving = selectedIds().filter(id => where(id)?.player === player && where(id)?.zone === "deck")
        if (!moving.length) return notify("山札のカードを選択してください。")
        const value = byId("inspectDeckPosition")?.value?.trim()
        const position = Number(value)
        if (!value || !Number.isInteger(position) || position < 1 || position > deck.length) return notify("山札内の位置を入力してください。")
        const finalIndex = Math.min(position - 1, deck.length - moving.length)
        if (reorderZone(moving, player, "deck", finalIndex, true)) {
            inspectContext.page = Math.floor(finalIndex / currentInspectorPageSize())
            renderZoneInspector()
        }
    }
    else if (["selected-deck-draw", "selected-deck-peek", "selected-deck-discard", "selected-deck-shuffle"].includes(action)) {
        const operation = action.slice("selected-deck-".length)
        const player = button.dataset.player
        operateSelectedDeck(operation, player, byId(`selectedDeck_${player}_${operation}`)?.value)
    }
    else if (action === "card-counter") transact("選択したカードのカウンターを変更", () => {
        for (const id of selectedIds()) state.cards[id].counter = integer(state.cards[id].counter + Number(button.dataset.delta), -99999, 99999)
    })
    else if (action === "reset-counter") transact("選択したカードのカウンターを0に変更", () => {
        for (const id of selectedIds()) state.cards[id].counter = 0
    })
    else if (action === "save-note") {
        const id = selectedIds()[0]
        const note = byId("cardNote").value
        if (id) transact("カードの一時メモを変更", () => {state.cards[id].note = note})
    }
    else if (action === "meter") transact("プレイヤーのカウンターを変更", () => {
        const meter = state.players[button.dataset.player].meters[Number(button.dataset.index)]
        meter.value = integer(meter.value + Number(button.dataset.delta), -99999, 99999)
    })
    else if (action === "inspect-select-all") {
        for (const id of visibleInspectorIds()) ui.selection.add(id)
        render()
    }
    else if (action === "inspect-show-all") {inspectContext.limit = null
        inspectContext.snapshot = null
        inspectContext.page = 0
        renderZoneInspector()
        captureReplayFrame(`${state.players[inspectContext.player].name}の山札をすべて確認`)
    }
    else if (["inspect-move", "inspect-top", "inspect-bottom"].includes(action)) {
        const target = action === "inspect-move" ? byId("inspectDestination").value : "deck"
        const position = action === "inspect-top" ? "first" : "last"
        const moving = selectedIds()
        moveCards(moving, inspectContext.player, target, position)
        if (inspectContext.snapshot) inspectContext.snapshot = inspectContext.snapshot.filter(id => !moving.includes(id))
        ui.selection.clear()
        render()
    }
    else if (action === "deck-copy-other") {
        if (!state.showOpponent) return
        collectDeckDraft()
        const other = editorPlayer === "p1" ? "p2" : "p1"
        deckDrafts[other] = copy(deckDrafts[editorPlayer])
        channelDrafts[other] = channelDrafts[editorPlayer]
        notify("もう片側の入力にコピーしました。「両方のデッキを保存」で山札を作成できます。")
    }
    else if (action === "apply-deck") applyDeck(false)
    else if (action === "apply-both-decks") applyDeck(true)
    else if (action === "add-zone") addZone()
    else if (action === "delete-zone") deleteZone(button.dataset.zone)
    else if (action === "apply-settings") {
        transact("ゾーン名と表示設定を変更", applySettingsRaw)
        closeModal()
    }
    else if (action === "clear-board") {
        const label = state.showOpponent ? "両方の盤面" : "自分の盤面"
        if (!confirm(`${label}から通常カードを取り除きます。チャンネル・カラーカード・カード登録・デッキの入力内容は残します。実行しますか？`)) return
        transact(`${label}をクリア`, () => {
            for (const player of visiblePlayerIds()) {
                for (const zone of state.zones) {
                    if (zone.id === "channel") continue
                    for (const id of state.locations[player][zone.id]) if (!colorForCard(id)) delete state.cards[id]
                    state.locations[player][zone.id] = state.locations[player][zone.id].filter(id => colorForCard(id))
                }
                for (const meter of state.players[player].meters) meter.value = 0
            }
        })
        closeModal()
    }
    else if (action === "delete-definition") {
        const id = button.dataset.definition
        const used = Object.values(state.cards).some(card => card.definition === id) || playerIds.some(player => state.channelDefinitions[player] === id || state.decklists[player].some(item => item.definition === id)) || savedDeckUsesDefinition(id) || deckManagerUsesDefinition(id)
        if (!used && !isColorDefinition(state.catalog[id])) {
            transact("未使用のカード登録を削除", () => {delete state.catalog[id]})
            showCatalog()
        }
    }
}
// Selection remains a view operation: it never adds undo or replay steps.
let cardSelectionAnchor = null
let cardRangeSelection = null
let cardRangeIgnoreClickUntil = 0
function emptyCardSelectionSurface(target) {
    if (appPage !== "board" || replay.mode === "replay") return null
    if (target.closest("button, input, select, textarea, a, label, [contenteditable=true], [data-card-id], [data-action], .inspect-item")) return null
    const surface = target.closest(".zone-inspect-grid, #board")
    return surface && (!byId("modal").open || surface.closest("#modal")) ? surface : null
}
function clearCardSelection() {
    if (!ui.selection.size) return false
    ui.selection.clear()
    cardSelectionAnchor = null
    ui.tab = "operation"
    refreshSelectionUI()
    return true
}
function cardSelectionScope(element) {
    return element.closest(".zone-inspect-grid, .zone-cards, .niji-stack")
}
function selectCardByClick(element, event) {
    const id = element.dataset.cardId
    if (!Object.hasOwn(state.cards, id)) return
    const multiple = event.shiftKey || event.ctrlKey || event.metaKey || modalKind === "zone" || (mobileViewport?.matches && mobileUi.multiple)
    const scope = cardSelectionScope(element)
    const ordered = scope ? [...scope.querySelectorAll("[data-card-id]")].map(card => card.dataset.cardId) : []
    const anchor = ordered.indexOf(cardSelectionAnchor), target = ordered.indexOf(id)
    if (event.shiftKey && !ui.selection.has(id) && anchor >= 0 && target >= 0) {
        for (const selected of ordered.slice(Math.min(anchor, target), Math.max(anchor, target) + 1)) ui.selection.add(selected)
    } else {
        if (!multiple) ui.selection.clear()
        if (multiple && ui.selection.has(id)) ui.selection.delete(id)
        else ui.selection.add(id)
        cardSelectionAnchor = id
    }
    const place = where(id)
    if (place) ui.movePlayer = place.player
    if (!ui.selection.size) ui.tab = "operation"
    else if (ui.tab !== "effects") ui.tab = "selection"
    refreshSelectionUI()
}
function visibleCardRectangle(element, surface, clipCache = new Map()) {
    const rect = element.getBoundingClientRect()
    const clipped = {left: Math.max(0, rect.left), top: Math.max(0, rect.top), right: Math.min(innerWidth, rect.right), bottom: Math.min(innerHeight, rect.bottom)}
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        let clip = clipCache.get(parent)
        if (!clip) {
            const style = getComputedStyle(parent)
            const x = /(auto|scroll|hidden|clip)/.test(style.overflowX)
            const y = /(auto|scroll|hidden|clip)/.test(style.overflowY)
            clip = {x, y, bounds: x || y ? parent.getBoundingClientRect() : null}
            clipCache.set(parent, clip)
        }
        if (clip.x) {
            clipped.left = Math.max(clipped.left, clip.bounds.left)
            clipped.right = Math.min(clipped.right, clip.bounds.right)
        }
        if (clip.y) {
            clipped.top = Math.max(clipped.top, clip.bounds.top)
            clipped.bottom = Math.min(clipped.bottom, clip.bounds.bottom)
        }
        if (parent === surface) break
    }
    return clipped
}
function beginCardRangeSelection(event) {
    if (appPage !== "board" || replay.mode === "replay" || event.button !== 0 || event.isPrimary === false || (event.pointerType && event.pointerType !== "mouse") || ui.dragging) return
    const surface = emptyCardSelectionSurface(event.target)
    if (!surface) return
    event.preventDefault()
    cardRangeSelection = {pointer: event.pointerId, surface, startX: event.clientX, startY: event.clientY, initial: event.shiftKey || event.ctrlKey || event.metaKey ? new Set(selectedIds()) : new Set(), box: null, frame: null, pending: null}
}
function updateCardRangeSelection(event) {
    const range = cardRangeSelection
    if (!range || range.pointer !== event.pointerId) return
    if (replay.mode === "replay" || !range.surface.isConnected) {finishCardRangeSelection(); return}
    if (!range.box && !range.pending && Math.hypot(event.clientX - range.startX, event.clientY - range.startY) < 5) return
    event.preventDefault()
    range.pending = {pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY}
    if (typeof globalThis.requestAnimationFrame !== "function") {
        const pending = range.pending
        range.pending = null
        applyCardRangeSelection(pending)
    } else if (range.frame === null) {
        range.frame = globalThis.requestAnimationFrame(() => {
            range.frame = null
            const pending = range.pending
            range.pending = null
            if (cardRangeSelection === range && pending) applyCardRangeSelection(pending)
        })
    }
}
function applyCardRangeSelection(event) {
    const range = cardRangeSelection
    if (!range || range.pointer !== event.pointerId) return
    if (replay.mode === "replay" || !range.surface.isConnected) {finishCardRangeSelection(); return}
    if (!range.box && Math.hypot(event.clientX - range.startX, event.clientY - range.startY) < 5) return
    const bounds = range.surface.getBoundingClientRect()
    const left = Math.max(0, bounds.left, Math.min(range.startX, event.clientX))
    const top = Math.max(0, bounds.top, Math.min(range.startY, event.clientY))
    const right = Math.min(innerWidth, bounds.right, Math.max(range.startX, event.clientX))
    const bottom = Math.min(innerHeight, bounds.bottom, Math.max(range.startY, event.clientY))
    const next = new Set(range.initial)
    const clipCache = new Map()
    for (const element of range.surface.querySelectorAll("[data-card-id]")) {
        const id = element.dataset.cardId
        if (!Object.hasOwn(state.cards, id)) continue
        const rect = visibleCardRectangle(element, range.surface, clipCache)
        if (rect.right > rect.left && rect.bottom > rect.top && rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom) next.add(id)
    }
    // Complete geometry reads before writing the selection overlay or sidebar.
    if (!range.box) {
        range.box = document.createElement("div")
        range.box.className = "card-selection-box"
        range.box.setAttribute("aria-hidden", "true")
        ;(range.surface.closest("#modal") || document.body).appendChild(range.box)
        document.body.classList.add("range-selecting")
    }
    Object.assign(range.box.style, {left: `${left}px`, top: `${top}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px`})
    const tab = next.size ? ui.tab === "effects" ? "effects" : "selection" : "operation"
    if (ui.tab === tab && ui.selection.size === next.size && [...next].every(id => ui.selection.has(id))) return
    ui.selection = next
    const first = selectedIds()[0]
    if (first) {cardSelectionAnchor = first; ui.movePlayer = where(first).player}
    ui.tab = tab
    refreshSelectionUI()
}
function finishCardRangeSelection(event) {
    const range = cardRangeSelection
    if (!range || (event && range.pointer !== event.pointerId)) return
    if (range.frame !== null && typeof globalThis.cancelAnimationFrame === "function") globalThis.cancelAnimationFrame(range.frame)
    range.frame = null
    range.pending = null
    if (event?.type === "pointerup" && replay.mode !== "replay" && range.surface.isConnected) applyCardRangeSelection(event)
    if (range.box) {
        cardRangeIgnoreClickUntil = Date.now() + 350
        range.box.remove()
    } else if (event?.type === "pointerup" && emptyCardSelectionSurface(event.target) === range.surface) clearCardSelection()
    cardRangeSelection = null
    document.body.classList.remove("range-selecting")
}
document.addEventListener("pointerdown", beginCardRangeSelection)
document.addEventListener("pointermove", updateCardRangeSelection)
document.addEventListener("pointerup", finishCardRangeSelection)
document.addEventListener("pointercancel", finishCardRangeSelection)
globalThis.addEventListener?.("blur", () => finishCardRangeSelection())

document.addEventListener("click", event => {
    if (Date.now() < cardRangeIgnoreClickUntil) {
        cardRangeIgnoreClickUntil = 0
        if (emptyCardSelectionSurface(event.target)) {event.preventDefault(); return}
    }
    const navigation = event.target.closest("a[href]")
    if (appPage === "board" && navigation && (/^deck\/?(?:index\.html)?$/.test(navigation.getAttribute("href")) || (navigation.href === appDeckManagerURL()))) {
        event.preventDefault()
        goToDeckManager()
        return
    }
    const button = event.target.closest("[data-action]")
    if (button) {
        if (button.disabled) return
        try {handleAction(button)} catch (error) {
            console.error("Action handler failed", error)
            notify(`操作できませんでした。${error.message}`, true)
        }
        return
    }
    if (replay.mode === "replay") return
    const card = event.target.closest("[data-card-id]")
    if (!card) {
        if (emptyCardSelectionSurface(event.target)) clearCardSelection()
        return
    }
    selectCardByClick(card, event)
})
document.addEventListener("contextmenu", handleFieldCardContextMenu)

document.addEventListener("dblclick", event => {
    if (replay.mode === "replay") return
    const pile = event.target.closest(".zone-deck, .zone-discard")
    if (pile?.dataset.dropPlayer) {
        inspectZone(pile.dataset.dropPlayer, pile.dataset.dropZone)
        return
    }
    const card = event.target.closest("[data-card-id]")
    if (!card) return
    const id = card.dataset.cardId
    if (!Object.hasOwn(state.cards, id)) return
    const place = where(id)
    if (place?.zone === "deck" && modalKind !== "zone") return
    if (place?.zone === "colorline" && colorForCard(id)) {
        transact("カラーカードの表裏を反転", () => {state.cards[id].faceDown = !state.cards[id].faceDown})
    } else preview(id)
})
document.addEventListener("input", event => {
    if (replay.mode === "replay") return
    const element = event.target
    if (handleDeckManagerInput(element) || handleCatalogInput(element) || handleDeckEditorInput(element)) return
    if (playerIds.includes(element.dataset.countPlayer) && ["drawCount", "peekCount"].includes(element.dataset.playerCount)) ui.playerDeckCounts[element.dataset.countPlayer][element.dataset.playerCount] = integer(element.value, 1, 500)
    else if (element.id === "drawCount") ui.drawCount = integer(element.value, 1, 500)
    else if (element.id === "peekCount") ui.peekCount = integer(element.value, 1, 500)
    else if (["drawCount", "peekCount", "discardCount"].includes(element.dataset.deckCount)) ui[element.dataset.deckCount] = integer(element.value, 1, 500)
    else if (element.id === "initialCount") ui.initialCount = integer(element.value, 0, 500, 0)

})
document.addEventListener("change", event => {
    const element = event.target
    if (element.id === "replaySeek") {seekReplay(element.value); return}
    if (element.id === "replayStepSeconds") {setReplayStepSeconds(element.value); return}
    if (replay.mode === "replay") return
    if (handleDeckManagerChange(element) || handleCatalogChange(element) || handleDeckEditorChange(element)) return
    if (element.id === "bothHands") {ui.bothHands = element.checked
        captureReplayFrame("手札の表示を変更")
        if (replay.recording) scheduleSave()
        renderBoard()
    }
    else if (element.id === "movePlayer") {
        ui.movePlayer = playerIds.includes(element.value) ? element.value : "p1"
        normalizePlayerView()
        renderSideContent()
    }
    else if (element.matches("select[data-pile-side]")) ui.pileMoveSide = element.value === "opponent" ? "opponent" : "self"
    else if (element.matches("select[data-pile-destination]")) ui.pileMoveZone = element.value
    else if (element.id === "moveZone" || element.id === "inspectDestination") ui.moveZone = element.value
    else if (element.id === "deckMoveDestination") ui.deckMoveZone = element.value
    else if (element.id === "movePosition" || element.id === "deckMovePosition") ui.position = element.value
    else if (element.id === "newCardType") {
        syncCardDetailFields({cardType: element.value})
    }
    else if (element.hasAttribute("data-catalog-class")) {
        const id = element.dataset.definition
        const previous = state.catalog[id]?.className || ""
        const updated = updateCatalogCardDetail(id, "className", readCardDetailClasses(id))
        if (updated && (state.catalog[id]?.className || "") !== previous) {
            const summary = element.closest(".catalog-entry")?.querySelector(".catalog-card-summary")
            if (summary) summary.textContent = libraryCardSummary(state.catalog[id])
            const legacy = element.closest("fieldset")?.querySelector(".help-note")
            if (legacy) legacy.remove()
        } else if (!updated) element.checked = splitCardClasses(previous).includes(element.value)
    }
    else if (element.dataset.catalogColor) {
        const id = element.dataset.definition
        updateCatalogCardDetail(id, "colors", readCardDetailColors(id))
        syncCardDetailFields(state.catalog[id], id)
    }
    else if (element.dataset.catalogDetail) {
        const field = element.dataset.catalogDetail
        const id = element.dataset.definition
        updateCatalogCardDetail(id, field, element.value)
        const item = state.catalog[id]
        if (item) {
            element.value = field === "cardType" ? textCardType(item) : field === "tags" ? (item.tags || []).join(", ") : (item[field] ?? "")
            if (field === "cardType") syncCardDetailFields(item, id)
        }
    }
    else if (element.dataset.catalogName) {
        const name = element.value.trim()
        const id = element.dataset.catalogName
        if (!name) {element.value = state.catalog[id].name
            return notify("カード名は空にできません。", true)
        }
        transact("登録カードの名前を変更", () => {state.catalog[id].name = name})
    }
    else if (element.dataset.catalogId) {
        const id = element.dataset.catalogId
        const previous = state.catalog[id]?.sourceCardKey || ""
        const scrollTop = document.querySelector(".catalog-list")?.scrollTop || 0
        if (!updateCatalogCardId(id, element.value)) element.value = previous
        else if ((state.catalog[id]?.sourceCardKey || "") !== previous) {
            renderCatalogResults()
            const list = document.querySelector(".catalog-list")
            if (list) list.scrollTop = scrollTop
        }
    }
    else if (element.dataset.catalogText) {
        const text = element.value
        transact("登録カードの説明を変更", () => {state.catalog[element.dataset.catalogText].text = text})
    }
})
byId("imagePicker").addEventListener("change", async event => {
    const files = [...event.target.files]
    event.target.value = ""
    await importImages(files)
})
byId("statePicker").addEventListener("change", async event => {
    const file = event.target.files[0]
    event.target.value = ""
    await readStateFile(file)
})
byId("replayPicker").addEventListener("change", async event => {
    const file = event.target.files[0]
    event.target.value = ""
    await readReplayFile(file)
})
byId("modal").addEventListener("close", () => {
    if (byId("modal").open) return
    if (appPage === "deck" && deckManagerPendingLeave) {finishDeckManagerLeave(false); return}
    clearDeckExportPreview()
    modalKind = ""
    inspectContext = null
    previewCardId = null
    previewReturnContext = null
    replay.cutInEditor = null
    if (appPage === "deck") renderDeckPage(); else captureReplayFrame("山札の確認を終了")
})
document.addEventListener("dragstart", event => {
    if (replay.mode === "replay") {event.preventDefault(); return}
    const element = event.target.closest("[data-card-id]")
    if (!element) return
    const id = element.dataset.cardId
    if (!Object.hasOwn(state.cards, id) || where(id)?.zone === "channel") {event.preventDefault(); return}
    const preserveSelection = !ui.selection.has(id)
    const inspection = modalKind === "zone" && byId("modal").contains(element) && element.closest(".zone-inspect-grid") ? inspectContext : null
    const observed = inspection ? new Set(inspectorIds()) : null
    const ids = (preserveSelection ? [id] : selectedIds()).filter(selected => !observed || observed.has(selected))
    if (!preserveSelection) ui.selection = new Set(ids)
    cardDrag = {ids, preserveSelection}
    inspectorDrag = inspection ? {context: inspection, ids, owners: new Map(ids.map(selected => [selected, where(selected).player]))} : null
    event.dataTransfer.setData("text/plain", JSON.stringify(ids))
    event.dataTransfer.effectAllowed = "move"
    ui.dragging = true
})
let activeDropZone = null
let dropIndicator = null
let inspectorDrag = null
let cardDrag = null
function clearDropFeedback() {
    activeDropZone?.classList.remove("drag-over")
    activeDropZone = null
    dropIndicator?.remove()
    dropIndicator = null
}
function boardDropPosition(zone, event) {
    const player = zone.dataset.dropPlayer
    const zoneId = zone.dataset.dropZone
    if (zoneId === "niji" && playerIds.includes(player)) return {boundary: 0, reference: null}
    const current = state.locations[player]?.[zoneId]
    if (!current) return null
    if (zoneId === "deck") return {boundary: 0, reference: null}
    if (Object.hasOwn(underCardParents, zoneId) || zoneById(zoneId)?.mode === "pile") return {boundary: current.length, reference: null}
    const cardsBox = zone.querySelector(".zone-cards")
    if (!cardsBox) return null
    const currentIds = new Set(current)
    const elements = [...cardsBox.querySelectorAll("[data-card-id]")]
        .filter(element => currentIds.has(element.dataset.cardId))
    if (!elements.length) return {boundary: 0, reference: null}
    const direction = getComputedStyle(cardsBox).flexDirection
    const vertical = direction.startsWith("column")
    const reverse = direction.endsWith("reverse")
    const coordinate = vertical ? event.clientY : event.clientX
    let boundary = elements.length
    for (let index = 0; index < elements.length; index += 1) {
        const rect = elements[index].getBoundingClientRect()
        const middle = vertical ? (rect.top + rect.bottom) / 2 : (rect.left + rect.right) / 2
        if (reverse ? coordinate > middle : coordinate < middle) {boundary = index; break}
    }
    return {boundary, reference: elements[Math.min(boundary, elements.length - 1)], before: boundary < elements.length, vertical, reverse}
}
function inspectorDropPosition(grid, event) {
    const elements = [...grid.querySelectorAll(".inspect-item")]
    const start = inspectContext.page * currentInspectorPageSize()
    if (!elements.length) return {boundary: start, reference: null}
    const rows = []
    elements.forEach((element, index) => {
        const rect = element.getBoundingClientRect()
        let row = rows[rows.length - 1]
        if (!row || Math.abs(rect.top - row.top) > 6) {
            row = {top: rect.top, bottom: rect.bottom, start: index, end: index, elements: []}
            rows.push(row)
        }
        row.bottom = Math.max(row.bottom, rect.bottom)
        row.end = index + 1
        row.elements.push({element, rect})
    })
    let row = rows[rows.length - 1]
    for (let index = 0; index < rows.length - 1; index += 1) {
        if (event.clientY < (rows[index].bottom + rows[index + 1].top) / 2) {row = rows[index]; break}
    }
    let local = row.end
    for (let index = 0; index < row.elements.length; index += 1) {
        const rect = row.elements[index].rect
        if (event.clientX < (rect.left + rect.right) / 2) {local = row.start + index; break}
    }
    const reference = local < row.end ? elements[local] : elements[row.end - 1]
    return {boundary: start + local, reference, before: local < row.end, vertical: false, reverse: false}
}
function dropPosition(zone, event) {
    return zone.dataset.inspectorDrop === "true" ? inspectorDropPosition(zone, event) : boardDropPosition(zone, event)
}
function showDropIndicator(position, zone) {
    if (!position?.reference) {dropIndicator?.remove(); dropIndicator = null; return}
    if (!dropIndicator) {
        dropIndicator = document.createElement("div")
        dropIndicator.className = "drop-insertion-marker"
    }
    const parent = zone.dataset.inspectorDrop === "true" ? byId("modal") : document.body
    if (dropIndicator.parentElement !== parent) parent.appendChild(dropIndicator)
    const rect = position.reference.getBoundingClientRect()
    const before = position.before !== position.reverse
    if (position.vertical) {
        dropIndicator.style.left = `${rect.left}px`
        dropIndicator.style.top = `${(before ? rect.top : rect.bottom) - 2}px`
        dropIndicator.style.width = `${rect.width}px`
        dropIndicator.style.height = "4px"
    } else {
        dropIndicator.style.left = `${(before ? rect.left : rect.right) - 2}px`
        dropIndicator.style.top = `${rect.top}px`
        dropIndicator.style.width = "4px"
        dropIndicator.style.height = `${rect.height}px`
    }
}
function acceptCardDrop(event) {
    if (canDropInspectorOutside(event)) {
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        clearDropFeedback()
        return
    }
    const zone = event.target.closest("[data-drop-zone]")
    if (!zone || !ui.dragging) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    if (activeDropZone && activeDropZone !== zone) activeDropZone.classList.remove("drag-over")
    activeDropZone = zone
    zone.classList.add("drag-over")
    showDropIndicator(dropPosition(zone, event), zone)
}
document.addEventListener("dragenter", acceptCardDrop)
document.addEventListener("dragover", acceptCardDrop)
document.addEventListener("dragleave", event => {
    const zone = event.target.closest("[data-drop-zone]")
    if (zone && zone === activeDropZone && !zone.contains(event.relatedTarget)) clearDropFeedback()
})
document.addEventListener("dragend", () => {
    ui.dragging = false
    inspectorDrag = null
    cardDrag = null
    clearDropFeedback()
})
function canDropInspectorOutside(event) {
    if (!ui.dragging || replay.mode === "replay" || modalKind !== "zone" || !inspectorDrag || inspectorDrag.context !== inspectContext || !byId("modal").open) return false
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY) || event.clientX < 0 || event.clientY < 0 || event.clientX >= globalThis.innerWidth || event.clientY >= globalThis.innerHeight) return false
    const bounds = byId("modal").getBoundingClientRect()
    return event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom
}
function dropInspectorCardsToHand(ids, drag) {
    if (!drag || drag.context !== inspectContext || modalKind !== "zone") return false
    const observed = new Set(inspectorIds())
    const moving = [...new Set(ids)].filter(id => drag.ids.includes(id) && observed.has(id) && where(id)?.player === drag.owners.get(id) && !colorForCard(id) && where(id)?.zone !== "channel")
    if (!moving.length) return false
    const previousSnapshot = inspectContext.snapshot
    const succeeded = transact(`${moving.length}枚を元のプレイヤーの手札へ移動`, () => {
        for (const player of playerIds) {
            const cards = moving.filter(id => drag.owners.get(id) === player)
            if (cards.length) moveRaw(cards, player, "hand")
        }
        if (previousSnapshot) drag.context.snapshot = previousSnapshot.filter(id => !moving.includes(id))
    })
    if (!succeeded) {
        if (previousSnapshot) {drag.context.snapshot = previousSnapshot; renderZoneInspector()}
        return false
    }
    ui.selection = new Set(selectedIds().filter(id => !moving.includes(id)))
    refreshSelectionUI()
    return true
}
document.addEventListener("drop", event => {
    if (replay.mode === "replay") return
    const outsideInspector = canDropInspectorOutside(event)
    const zone = event.target.closest("[data-drop-zone]")
    if ((!zone && !outsideInspector) || !ui.dragging) return
    event.preventDefault()
    const position = outsideInspector ? null : dropPosition(zone, event)
    const drag = inspectorDrag
    const selection = cardDrag
    ui.dragging = false
    inspectorDrag = null
    cardDrag = null
    clearDropFeedback()
    try {
        const ids = JSON.parse(event.dataTransfer.getData("text/plain"))
        if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && Object.hasOwn(state.cards, id))) return
        if (!selection || ids.length !== selection.ids.length || ids.some((id, index) => id !== selection.ids[index])) return
        if (outsideInspector) {dropInspectorCardsToHand(ids, drag); return}
        if (!position) return
        if (!selection.preserveSelection) {
            ui.selection = new Set(ids)
            ui.movePlayer = zone.dataset.dropPlayer
            if (ui.tab !== "effects") ui.tab = "selection"
        }
        const succeeded = zone.dataset.dropZone === "niji" ? dropCardsInNiji([...new Set(ids)], zone.dataset.dropPlayer) : dropCardsAt([...new Set(ids)], zone.dataset.dropPlayer, zone.dataset.dropZone, position.boundary, zone.dataset.inspectorDrop === "true")
        if (!succeeded) refreshSelectionUI()
    } catch (error) {
        console.error("Drag operation failed", error)
        notify("カードを移動できませんでした。", true)
    }
})
document.addEventListener("scroll", () => {if (replay.mode === "replay") positionReplayCutIn()}, true)
globalThis.addEventListener?.("resize", () => {if (replay.mode === "replay") positionReplayCutIn()})
document.addEventListener("keydown", event => {
    if (appPage === "deck") {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !byId("modal").open) {event.preventDefault(); saveCurrentNamedDeck()}
        return
    }
    if (!storageReady) return
    if (event.key === "Escape" && mobileUi.panelOpen && !byId("modal").open) {event.preventDefault(); setMobilePanel(false); return}
    const editing = event.target.matches("input, textarea, select, [contenteditable=true]")
    if (editing || byId("modal").open) return
    const key = event.key.toLowerCase()
    const modifier = event.ctrlKey || event.metaKey
    if (replay.mode === "replay") {
        if (key === " " && !event.target.matches("button")) {event.preventDefault(); toggleReplayPlayback()}
        else if (key === "arrowleft") {event.preventDefault(); seekReplay(replay.index - 1)}
        else if (key === "arrowright") {event.preventDefault(); seekReplay(replay.index + 1)}
        return
    }
    if (modifier && key === "s") {event.preventDefault()
        saveJSON()
    }
    else if (modifier && key === "z") {event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
    }
    else if (modifier && key === "x") {event.preventDefault()
        redo()
    }
    else if (!modifier && !event.altKey && key === "d") draw()
    else if (!modifier && !event.altKey && key === "r") operateSelection("rotate")
    else if (!modifier && !event.altKey && key === "f") operateSelection("flip")
    else if (key === "escape") {ui.selection.clear()
        render()
    }
})
document.addEventListener("DOMContentLoaded", async () => {
    if (appDeckRedirect) {location.replace(appDeckManagerURL()); return}
    if (localDeckBridge) {await serveLocalDeckTransfer(); return}
    render()
    if (!localDeckLegacyEntry) await loadBundledCardDefinitions()
    const ready = await initializeStorage()
    if (!ready && !localDeckLegacyEntry && bundledDefinitionsCache !== null) {
        try {addBundledCardsToState(state)} catch (error) {notify(`初期カードを読み込めませんでした。${error.message}`, true)}
    }
    if (localDeckRoot && ready) await initializeLocalDeckTransfer()
    else {localDeckTransferPending = false; render()}
})
