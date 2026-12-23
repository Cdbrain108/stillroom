const SDK = "https://www.gstatic.com/firebasejs/11.6.0";
const CHATS_COLLECTION = "stillroomUsers";
const STORAGE_PREFIX = "stillroom";
let cached = null;

export async function getFirebaseClient() {
  if (cached) return cached;
  try {
    const res = await fetch("/firebase-config.json");
    if (!res.ok) return null;
    const { config } = await res.json();
    if (!config) return null;
    const [{ initializeApp, getApps }, authMod, fsMod, stMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
      import(`${SDK}/firebase-storage.js`),
    ]);
    const app = getApps().length ? getApps()[0] : initializeApp(config);
    const auth = authMod.getAuth(app);
    const db = fsMod.getFirestore(app);
    const storage = stMod.getStorage(app);
    cached = { app, auth, db, storage, authMod, fsMod, stMod };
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

function safeId(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 128);
}

// Firestore rejects undefined values inside objects/arrays.
function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out;
  }
  return value;
}

export async function fetchCloudChats(fb, uid) {
  if (!fb || !uid) return [];
  const userKey = safeId(uid);
  const { db, fsMod } = fb;
  const colRef = fsMod.collection(db, CHATS_COLLECTION, userKey, "chats");
  const snap = await fsMod.getDocs(fsMod.query(colRef, fsMod.limit(50)));
  const chats = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  chats.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  return chats;
}

export async function saveCloudChat(fb, uid, chat) {
  if (!fb || !uid || !chat?.id) return;
  const userKey = safeId(uid);
  const chatKey = safeId(chat.id);
  const { db, fsMod } = fb;
  const docRef = fsMod.doc(db, CHATS_COLLECTION, userKey, "chats", chatKey);
  const payload = stripUndefined({
    ...chat,
    id: chatKey,
    updatedAt: Number(chat.updatedAt || Date.now()),
    createdAt: Number(chat.createdAt || chat.updatedAt || Date.now()),
  });
  await fsMod.setDoc(docRef, payload, { merge: true });
}

export async function deleteCloudChat(fb, uid, chatId) {
  if (!fb || !uid || !chatId) return;
  const userKey = safeId(uid);
  const chatKey = safeId(chatId);
  const { db, fsMod } = fb;
  const docRef = fsMod.doc(db, CHATS_COLLECTION, userKey, "chats", chatKey);
  await fsMod.deleteDoc(docRef);
}

export async function persistImageToStorage(fb, uid, chatId, imageUrl) {
  if (!fb || !uid || !chatId || !imageUrl || !imageUrl.startsWith("https://")) return imageUrl;
  if (imageUrl.includes("firebasestorage.googleapis.com") || imageUrl.includes("storage.googleapis.com")) {
    return imageUrl;
  }
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return imageUrl;
    const contentType = res.headers.get("content-type")?.split(";")[0].trim() || "image/png";
    if (!contentType.startsWith("image/")) return imageUrl;
    const blob = await res.blob();
    if (!blob.size || blob.size > 24 * 1024 * 1024) return imageUrl;
    const ext = contentType.includes("jpeg") ? "jpg" : contentType.includes("webp") ? "webp" : "png";
    const filePath = `${STORAGE_PREFIX}/${safeId(uid)}/chats/${safeId(chatId)}/${crypto.randomUUID()}.${ext}`;
    const fileRef = fb.stMod.ref(fb.storage, filePath);
    await fb.stMod.uploadBytes(fileRef, blob, { contentType });
    return await fb.stMod.getDownloadURL(fileRef);
  } catch {
    return imageUrl;
  }
}
