export class ProviderAdapterError extends Error {
  constructor(kind, message, { status, retryable = false } = {}) {
    super(message);
    this.name = "ProviderAdapterError";
    this.kind = kind;
    this.status = status;
    this.retryable = retryable;
  }
}

export function requireApiKey(value, provider) {
  const apiKey = value?.trim();
  if (!apiKey) {
    throw new ProviderAdapterError(
      "configuration",
      `${provider} API key is not configured.`,
    );
  }
  return apiKey;
}

export function extractJsonObject(text) {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function normalizeUsage(usage, inputKey, outputKey) {
  if (!usage || typeof usage !== "object") return undefined;
  const inputTokens = usage[inputKey];
  const outputTokens = usage[outputKey];
  if (
    !Number.isFinite(inputTokens) &&
    !Number.isFinite(outputTokens)
  ) {
    return undefined;
  }
  return {
    ...(Number.isFinite(inputTokens) ? { inputTokens } : {}),
    ...(Number.isFinite(outputTokens) ? { outputTokens } : {}),
  };
}

export function providerHttpError(status) {
  if (status === 401 || status === 403) {
    return new ProviderAdapterError("authentication", "Provider authentication failed.", {
      status,
    });
  }
  if (status === 429) {
    return new ProviderAdapterError("rate_limit", "Provider rate limit reached.", {
      status,
      retryable: true,
    });
  }
  if (status === 408 || status === 504) {
    return new ProviderAdapterError("timeout", "Provider request timed out.", {
      status,
      retryable: true,
    });
  }
  if (status === 404) {
    return new ProviderAdapterError("unavailable", "Configured model is unavailable.", {
      status,
    });
  }
  if (status >= 500) {
    return new ProviderAdapterError("unavailable", "Provider is unavailable.", {
      status,
      retryable: true,
    });
  }
  return new ProviderAdapterError("invalid_response", "Provider rejected the request.", {
    status,
  });
}

async function* readServerSentEvents(response, signal) {
  if (!response.body) {
    throw new ProviderAdapterError(
      "invalid_response",
      "Provider returned an empty stream.",
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamEnded = false;
  let receivedData = false;
  let eventName = "message";
  let dataLines = [];

  function readNext() {
    if (!signal) return reader.read();
    if (signal.aborted) return Promise.reject(new Error("Provider stream was aborted."));

    return new Promise((resolve, reject) => {
      const cleanup = () => signal.removeEventListener("abort", abortHandler);
      const abortHandler = () => {
        cleanup();
        reject(new Error("Provider stream was aborted."));
      };
      signal.addEventListener("abort", abortHandler, { once: true });
      reader.read().then(
        (result) => {
          cleanup();
          resolve(result);
        },
        (error) => {
          cleanup();
          reject(error);
        },
      );
    });
  }

  function readEvent(line) {
    if (line === "") {
      if (!dataLines.length) {
        eventName = "message";
        return null;
      }
      const event = { event: eventName, data: dataLines.join("\n") };
      receivedData = true;
      eventName = "message";
      dataLines = [];
      return event;
    }
    if (line.startsWith(":")) return null;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    const value =
      separator < 0
        ? ""
        : line.slice(separator + 1).replace(/^ /, "");
    if (field === "event") eventName = value;
    if (field === "data") dataLines.push(value);
    return null;
  }

  try {
    while (true) {
      const { done, value } = await readNext();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const event = readEvent(line);
        if (event) yield event;
      }
      if (done) {
        streamEnded = true;
        break;
      }
    }
    if (buffer) {
      const event = readEvent(buffer);
      if (event) yield event;
    }
    const finalEvent = readEvent("");
    if (finalEvent) yield finalEvent;
    if (!receivedData) {
      throw new ProviderAdapterError(
        "invalid_response",
        "Provider returned an empty stream.",
      );
    }
  } finally {
    try {
      if (!streamEnded) await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}

export async function* parseSSE(response, { signal } = {}) {
  for await (const event of readServerSentEvents(response, signal)) {
    if (!event.data) continue;
    if (event.data === "[DONE]") {
      yield { event: "stream_done", data: null };
      continue;
    }
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      throw new ProviderAdapterError(
        "invalid_response",
        "Provider returned malformed stream data.",
      );
    }
    yield { event: event.event, data };
  }
}

async function withRequest(adapter, config, input, options, consume) {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const abortFromCaller = () => controller.abort();

  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", abortFromCaller, { once: true });

  try {
    const request = adapter.createRequest(config, input, {
      stream: options.stream === true,
      signal: controller.signal,
    });
    const response = await options.fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal,
    });
    if (!response.ok) throw providerHttpError(response.status);
    return await consume(response);
  } catch (error) {
    if (error instanceof ProviderAdapterError) throw error;
    if (timedOut) {
      throw new ProviderAdapterError("timeout", "Provider request timed out.", {
        retryable: true,
      });
    }
    if (options.signal?.aborted) {
      throw new ProviderAdapterError("cancelled", "Provider request was cancelled.");
    }
    if (error?.name === "TimeoutError") {
      throw new ProviderAdapterError("timeout", "Provider request timed out.", {
        retryable: true,
      });
    }
    throw new ProviderAdapterError(
      "connection_failure",
      "Could not connect to provider.",
      { retryable: true },
    );
  } finally {
    clearTimeout(timeout);
    controller.abort();
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export function requestProvider(adapter, config, input, options = {}) {
  return withRequest(
    adapter,
    config,
    input,
    { ...options, fetchImpl: options.fetchImpl ?? globalThis.fetch },
    async (response) => {
      let body;
      try {
        body = await response.json();
      } catch {
        throw new ProviderAdapterError(
          "invalid_response",
          "Provider returned invalid JSON.",
        );
      }
      try {
        const parsed = adapter.parseResponse(body, input);
        return {
          ...parsed,
          rawProviderResponse: body,
          httpStatus: response.status,
        };
      } catch (error) {
        if (error instanceof ProviderAdapterError) throw error;
        throw new ProviderAdapterError(
          "invalid_response",
          "Provider returned an invalid response.",
        );
      }
    },
  );
}

export async function* streamProvider(adapter, config, input, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const abortFromCaller = () => controller.abort();

  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", abortFromCaller, { once: true });

  try {
    const request = adapter.createRequest(config, input, {
      stream: true,
      signal: controller.signal,
    });
    const response = await fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal,
    });
    if (!response.ok) throw providerHttpError(response.status);
    try {
      yield* adapter.parseStream(response, { signal: controller.signal });
    } catch (error) {
      if (timedOut) {
        throw new ProviderAdapterError("timeout", "Provider request timed out.", {
          retryable: true,
        });
      }
      if (options.signal?.aborted) {
        throw new ProviderAdapterError("cancelled", "Provider request was cancelled.");
      }
      if (error instanceof ProviderAdapterError) throw error;
      if (error?.name === "TimeoutError") {
        throw new ProviderAdapterError("timeout", "Provider request timed out.", {
          retryable: true,
        });
      }
      throw new ProviderAdapterError("invalid_response", "Provider returned malformed stream data.");
    }
  } catch (error) {
    if (timedOut) {
      throw new ProviderAdapterError("timeout", "Provider request timed out.", {
        retryable: true,
      });
    }
    if (options.signal?.aborted) {
      throw new ProviderAdapterError("cancelled", "Provider request was cancelled.");
    }
    if (error instanceof ProviderAdapterError) throw error;
    if (error?.name === "TimeoutError") {
      throw new ProviderAdapterError("timeout", "Provider request timed out.", {
        retryable: true,
      });
    }
    throw new ProviderAdapterError(
      "connection_failure",
      "Could not connect to provider.",
      { retryable: true },
    );
  } finally {
    clearTimeout(timeout);
    controller.abort();
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}
