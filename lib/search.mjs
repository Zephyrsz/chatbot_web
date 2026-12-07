const SEARCH_API_URL = "https://open.feedcoopapi.com/search_api/web_search";

/**
 * @param {string} argumentsText
 * @returns {string[]}
 */
export function parseQueries(argumentsText) {
  if (!argumentsText) return [];
  let data;
  try {
    data = JSON.parse(argumentsText);
  } catch {
    return [];
  }
  const query = data?.query;
  if (typeof query === "string" && query) return [query];
  if (Array.isArray(query)) return query.map((item) => String(item)).filter(Boolean);
  if (Array.isArray(data?.queries)) return data.queries.map((item) => String(item)).filter(Boolean);
  return [];
}

/**
 * @param {string} query
 */
export function buildSearchBody(query) {
  return {
    Query: query,
    SearchType: "web",
    Count: 10,
    Filter: {
      NeedContent: false,
      NeedUrl: true,
    },
    NeedSummary: true,
  };
}

/**
 * Run volc_search the same way as the Python demo.
 * The API key is the server env value, never a browser-supplied key.
 * @param {string} argumentsText
 * @param {string} searchApiKey
 * @param {(query: string, apiKey: string) => Promise<unknown>} [searchOne]
 * @returns {Promise<string>}
 */
export async function runVolcSearch(argumentsText, searchApiKey, searchOne = searchApi) {
  const queries = parseQueries(argumentsText);
  if (!queries.length) return "volc_search参数解析失败";
  if (!searchApiKey) return "volcSearchAPIKey is required for volc_search";

  const results = await Promise.all(queries.map(async (query) => {
    try {
      return await searchOne(query, searchApiKey);
    } catch (error) {
      console.error(`volc search fail, query=${query}, err=${error instanceof Error ? error.message : error}`);
      return null;
    }
  }));
  const success = results.filter((item) => item !== null);
  if (!success.length) return "volc_search工具调用失败";
  if (success.length === 1) return JSON.stringify({ result: success[0] });
  return JSON.stringify({ results: success });
}

/**
 * @param {string} query
 * @param {string} apiKey
 */
async function searchApi(query, apiKey) {
  if (!apiKey || !query) throw new Error("invalid request params");
  const response = await fetch(SEARCH_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildSearchBody(query)),
    signal: AbortSignal.timeout(5000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`search api status=${response.status}, body=${text}`);
  }
  return JSON.parse(text);
}
