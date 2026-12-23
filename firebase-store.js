import { randomUUID } from "node:crypto";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const CHATS_COLLECTION = "stillroomUsers";
const STORAGE_PREFIX = "stillroom";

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

function safeId(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 128);
}

export function createFirebaseStore(env = process.env) {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const storageBucket =
    env.FIREBASE_STORAGE_BUCKET?.trim() ||
    (projectId ? `${projectId}.firebasestorage.app` : undefined);
  const serviceAccountRaw = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

  if (!projectId && !serviceAccountRaw) {
    return {
      enabled: false,
      verifyToken: async () => null,
      listChats: async () => [],
      saveChat: async () => {},
      deleteChat: async () => {},
      persistImage: async (_uid, _chatId, url) => url,
    };
  }

  let app;
  try {
    if (getApps().length > 0) {
      app = getApps()[0];
    } else if (serviceAccountRaw) {
      const credentials = JSON.parse(serviceAccountRaw);
      app = initializeApp({
        credential: cert(credentials),
        projectId: projectId || credentials.project_id,
        storageBucket,
      });
    } else {
      app = initializeApp({ projectId, storageBucket });
    }
  } catch (err) {
    console.warn("Firebase Admin init failed; cloud chat sync disabled:", err?.message);
    return {
      enabled: false,
      verifyToken: async () => null,
      listChats: async () => [],
      saveChat: async () => {},
      deleteChat: async () => {},
      persistImage: async (_uid, _chatId, url) => url,
    };
  }

  const adminAuth = getAuth(app);
  const db = getFirestore(app);
  const bucket = storageBucket ? getStorage(app).bucket(storageBucket) : null;

  return {
    enabled: true,

    async verifyToken(idToken) {
      if (!idToken || typeof idToken !== "string") return null;
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        return {
          uid: decoded.uid,
          email: decoded.email || null,
          name: decoded.name || decoded.email || decoded.uid,
        };
      } catch {
        return null;
      }
    },

    async listChats(uid) {
      const userKey = safeId(uid);
      if (!userKey) return [];
      const snap = await db
        .collection(CHATS_COLLECTION)
        .doc(userKey)
        .collection("chats")
        .limit(50)
        .get();
      const chats = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      chats.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      return chats;
    },

    async saveChat(uid, chat) {
      const userKey = safeId(uid);
      const chatKey = safeId(chat?.id);
      if (!userKey || !chatKey) return;
      await db
        .collection(CHATS_COLLECTION)
        .doc(userKey)
        .collection("chats")
        .doc(chatKey)
        .set(
          {
            ...chat,
            id: chatKey,
            updatedAt: Number(chat.updatedAt || Date.now()),
            createdAt: Number(chat.createdAt || chat.updatedAt || Date.now()),
          },
          { merge: true },
        );
    },

    async deleteChat(uid, chatId) {
      const userKey = safeId(uid);
      const chatKey = safeId(chatId);
      if (!userKey || !chatKey) return;
      await db
        .collection(CHATS_COLLECTION)
        .doc(userKey)
        .collection("chats")
        .doc(chatKey)
        .delete();
    },

    async persistImage(uid, chatId, imageUrl) {
      const userKey = safeId(uid);
      const chatKey = safeId(chatId);
      if (!bucket || !userKey || !chatKey || !imageUrl) return imageUrl;
      if (!imageUrl.startsWith("https://")) return imageUrl;
      // Already persisted in Firebase Storage for this user/chat
      if (imageUrl.includes("storage.googleapis.com") && imageUrl.includes(`${STORAGE_PREFIX}/${userKey}/`)) {
        return imageUrl;
      }
      try {
        const res = await fetch(imageUrl, { signal: AbortSignal.timeout(25000) });
        if (!res.ok) return imageUrl;
        const contentType = res.headers.get("content-type")?.split(";")[0].trim() || "image/png";
        if (!contentType.startsWith("image/")) return imageUrl;
        const ext = contentType.includes("jpeg") ? "jpg" : contentType.includes("webp") ? "webp" : "png";
        const buffer = Buffer.from(await res.arrayBuffer());
        if (!buffer.length) return imageUrl;
        const filePath = `${STORAGE_PREFIX}/${userKey}/chats/${chatKey}/${randomUUID()}.${ext}`;
        const file = bucket.file(filePath);
        await file.save(buffer, {
          metadata: { contentType },
          resumable: false,
        });
        const [signedUrl] = await file.getSignedUrl({
          action: "read",
          expires: Date.now() + 1000 * 60 * 60 * 24 * 365 * 5,
        });
        return signedUrl;
      } catch {
        return imageUrl;
      }
    },
  };
}
