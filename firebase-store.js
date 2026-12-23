import { randomUUID } from "node:crypto";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

export function getPublicFirebaseConfig(env = process.env) {
  const apiKey = env.FIREBASE_API_KEY?.trim();
  const authDomain = env.FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const storageBucket = env.FIREBASE_STORAGE_BUCKET?.trim();
  const appId = env.FIREBASE_APP_ID?.trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return { apiKey, authDomain, projectId, storageBucket: storageBucket || `${projectId}.appspot.com`, appId };
}

export function createFirebaseStore(env = process.env) {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const storageBucket = env.FIREBASE_STORAGE_BUCKET?.trim() || (projectId ? `${projectId}.appspot.com` : undefined);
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
      if (!uid) return [];
      const snap = await db
        .collection("users")
        .doc(uid)
        .collection("chats")
        .orderBy("updatedAt", "desc")
        .limit(100)
        .get();
      return snap.docs.map((doc) => doc.data());
    },

    async saveChat(uid, chat) {
      if (!uid || !chat?.id) return;
      await db
        .collection("users")
        .doc(uid)
        .collection("chats")
        .doc(String(chat.id))
        .set(
          {
            ...chat,
            updatedAt: chat.updatedAt || Date.now(),
          },
          { merge: true },
        );
    },

    async deleteChat(uid, chatId) {
      if (!uid || !chatId) return;
      await db
        .collection("users")
        .doc(uid)
        .collection("chats")
        .doc(String(chatId))
        .delete();
    },

    async persistImage(uid, chatId, imageUrl) {
      if (!bucket || !uid || !chatId || !imageUrl) return imageUrl;
      if (!imageUrl.startsWith("https://")) return imageUrl;
      try {
        const res = await fetch(imageUrl);
        if (!res.ok) return imageUrl;
        const contentType = res.headers.get("content-type") || "image/png";
        const ext = contentType.includes("jpeg") ? "jpg" : contentType.includes("webp") ? "webp" : "png";
        const buffer = Buffer.from(await res.arrayBuffer());
        const filePath = `users/${uid}/chats/${chatId}/${randomUUID()}.${ext}`;
        const file = bucket.file(filePath);
        await file.save(buffer, {
          metadata: { contentType },
          resumable: false,
        });
        const [signedUrl] = await file.getSignedUrl({
          action: "read",
          expires: Date.now() + 1000 * 60 * 60 * 24 * 365 * 5, // 5 years
        });
        return signedUrl;
      } catch {
        return imageUrl;
      }
    },
  };
}
