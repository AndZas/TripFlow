// Both static demos compare local test credentials without saving the password.
/**
 * @param {string} password
 * @param {string} salt
 */
export async function pagesPassword(password, salt) {
  const utf8 = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode(salt), iterations: 600000,
  }, key, 256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}
