const DEFAULT_MAX_GLOBAL_STREAMS = 50;
const DEFAULT_MAX_USER_STREAMS = 2;
const DEFAULT_MAX_COMPANY_STREAMS = 15;
const DEFAULT_BACKPRESSURE_TIMEOUT_MS = 30_000;

function readPositiveInteger(env, name, defaultValue) {
  const rawValue = env[name];
  if (rawValue === undefined || rawValue === "") return defaultValue;

  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer.`);
  }
  return value;
}

export function readStreamConfiguration(env = process.env) {
  return {
    maxGlobalStreams: readPositiveInteger(
      env,
      "AI_STREAM_MAX_GLOBAL",
      DEFAULT_MAX_GLOBAL_STREAMS,
    ),
    maxUserStreams: readPositiveInteger(
      env,
      "AI_STREAM_MAX_PER_USER",
      DEFAULT_MAX_USER_STREAMS,
    ),
    maxCompanyStreams: readPositiveInteger(
      env,
      "AI_STREAM_MAX_PER_COMPANY",
      DEFAULT_MAX_COMPANY_STREAMS,
    ),
    backpressureTimeoutMs: readPositiveInteger(
      env,
      "AI_STREAM_DRAIN_TIMEOUT_MS",
      DEFAULT_BACKPRESSURE_TIMEOUT_MS,
    ),
  };
}

export function createStreamCapacityManager({
  maxGlobalStreams,
  maxUserStreams,
  maxCompanyStreams,
}) {
  for (const [name, value] of Object.entries({
    maxGlobalStreams,
    maxUserStreams,
    maxCompanyStreams,
  })) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${name} must be a positive safe integer.`);
    }
  }

  const activeTokens = new Set();
  const activeByUser = new Map();
  const activeByCompany = new Map();
  const activeByConversation = new Map();

  function removeUserToken(userId, token) {
    const userTokens = activeByUser.get(userId);
    if (!userTokens?.delete(token)) return;
    if (userTokens.size === 0) activeByUser.delete(userId);
  }

  function removeCompanyToken(companyId, token) {
    const companyTokens = activeByCompany.get(companyId);
    if (!companyTokens?.delete(token)) return;
    if (companyTokens.size === 0) activeByCompany.delete(companyId);
  }

  return {
    acquire({ requestId, userId, companyId, conversationId }) {
      if (typeof companyId !== "string" || companyId.length === 0) {
        throw new Error("companyId is required.");
      }
      if (activeByConversation.has(conversationId)) {
        return { acquired: false, reason: "conversation" };
      }
      if (activeTokens.size >= maxGlobalStreams) {
        return { acquired: false, reason: "global" };
      }

      const currentUserTokens = activeByUser.get(userId);
      if ((currentUserTokens?.size ?? 0) >= maxUserStreams) {
        return { acquired: false, reason: "user" };
      }

      const currentCompanyTokens = activeByCompany.get(companyId);
      if ((currentCompanyTokens?.size ?? 0) >= maxCompanyStreams) {
        return { acquired: false, reason: "company" };
      }

      const token = Symbol(requestId);
      let globalReserved = false;
      let userReserved = false;
      let companyReserved = false;
      let conversationReserved = false;

      try {
        activeTokens.add(token);
        globalReserved = true;

        const userTokens = currentUserTokens ?? new Set();
        userTokens.add(token);
        activeByUser.set(userId, userTokens);
        userReserved = true;

        const companyTokens = currentCompanyTokens ?? new Set();
        companyTokens.add(token);
        activeByCompany.set(companyId, companyTokens);
        companyReserved = true;

        activeByConversation.set(conversationId, token);
        conversationReserved = true;
      } catch (error) {
        if (
          conversationReserved &&
          activeByConversation.get(conversationId) === token
        ) {
          activeByConversation.delete(conversationId);
        }
        if (userReserved) removeUserToken(userId, token);
        if (companyReserved) removeCompanyToken(companyId, token);
        if (globalReserved) activeTokens.delete(token);
        throw error;
      }

      let released = false;
      return {
        acquired: true,
        releaseOnce() {
          if (released) return false;
          released = true;

          activeTokens.delete(token);
          removeUserToken(userId, token);
          removeCompanyToken(companyId, token);
          if (activeByConversation.get(conversationId) === token) {
            activeByConversation.delete(conversationId);
          }
          return true;
        },
      };
    },
    getSnapshot() {
      return {
        activeGlobal: activeTokens.size,
        activeByUser: Object.fromEntries(
          [...activeByUser].map(([userId, tokens]) => [userId, tokens.size]),
        ),
        activeByCompany: Object.fromEntries(
          [...activeByCompany].map(([companyId, tokens]) => [
            companyId,
            tokens.size,
          ]),
        ),
        activeConversations: activeByConversation.size,
      };
    },
  };
}
