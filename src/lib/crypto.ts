import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";

function getMasterKey(): Buffer {
  const hexKey = process.env.ENCRYPTION_KEY;
  if (!hexKey || hexKey.length !== 64) {
    throw new Error(
      "ENCRYPTION_KEY deve ser uma string hexadecimal de 64 caracteres (32 bytes)."
    );
  }
  return Buffer.from(hexKey, "hex");
}

export interface EncryptedBlob {
  encryptedPayload: string;
  iv: string;
  authTag: string;
}

/**
 * Criptografa um objeto JSON (ex: credenciais Pluggy/Gemini de um Workspace) com AES-256-GCM.
 */
export function encryptSecret(data: Record<string, unknown>): EncryptedBlob {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedPayload: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

/**
 * Descriptografa um blob AES-256-GCM salvo em `workspace_integrations`.
 */
export function decryptSecret<T = Record<string, unknown>>(
  blob: EncryptedBlob
): T {
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(blob.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(blob.authTag, "base64"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.encryptedPayload, "base64")),
    decipher.final(),
  ]);

  return JSON.parse(decrypted.toString("utf8")) as T;
}
