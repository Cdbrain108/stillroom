const SDK = "https://www.gstatic.com/firebasejs/11.6.0";
let cached = null;

export async function getFirebaseClient() {
  if (cached) return cached;
  try {
    const res = await fetch("/firebase-config.json");
    if (!res.ok) return null;
    const { config } = await res.json();
    if (!config) return null;
    const [{ initializeApp, getApps }, authMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
    ]);
    const app = getApps().length ? getApps()[0] : initializeApp(config);
    const auth = authMod.getAuth(app);
    cached = { auth, authMod };
    return cached;
  } catch {
    return null;
  }
}

export async function exchangeFirebaseSession(user) {
  const idToken = await user.getIdToken();
  const res = await fetch("/api/firebase-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || "Could not start Firebase session.");
  }
  return res.json();
}
