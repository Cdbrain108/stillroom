// Zero-service-account Firebase ID token verifier using the public Web API key
// (Identity Toolkit accounts:lookup REST endpoint). No JSON private key required.

const TOKEN_CACHE_TTL_MS = 2 * 60 * 1000;
const tokenCache = new Map();

export function getPublicFirebaseConfig(env = process.env) {
  const apiKey = env.FIREBASE_API_KEY?.trim();
  const authDomain = env.FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const storageBucket = env.FIREBASE_STORAGE_BUCKET?.trim();
  const appId = env.FIREBASE_APP_ID?.trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: storageBucket || `${projectId}.firebasestorage.app`,
    appId,
  };
}

function pruneCache() {
  if (tokenCache.size < 200) return;
  const now = Date.now();
  for (const [k, v] of tokenCache) {
    if (v.expiresAt <= now) tokenCache.delete(k);
  }
}

export function createFirebaseStore(env = process.env) {
  const config = getPublicFirebaseConfig(env);
  if (!config) {
    return {
      enabled: false,
      verifyToken: async () => null,
      listChats: async () => [],
      saveChat: async () => {},
      deleteChat: async () => {},
      persistImage: async (_uid, _chatId, url) => url,
    };
  }

  return {
    enabled: true,

    async verifyToken(idToken) {
      if (!idToken || typeof idToken !== "string" || idToken.length > 8192) return null;
      const cached = tokenCache.get(idToken);
      if (cached && cached.expiresAt > Date.now()) return cached.user;

      try {
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(config.apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ idToken }),
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!res.ok) return null;
        const data = await res.json();
        const account = data?.users?.[0];
        if (!account?.localId) return null;
        const user = {
          uid: account.localId,
          email: account.email || null,
          name: account.displayName || account.email || account.localId,
        };
        pruneCache();
        tokenCache.set(idToken, { user, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
        return user;
      } catch {
        return null;
      }
    },

    // Chats and images are now written directly by the authenticated browser
    // via client-side Firebase SDK (Firestore + Storage security rules).
    listChats: async () => [],
    saveChat: async () => {},
    deleteChat: async () => {},
    persistImage: async (_uid, _chatId, url) => url,
  };
}
