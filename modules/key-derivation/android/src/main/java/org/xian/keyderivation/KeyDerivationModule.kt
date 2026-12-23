package org.xian.keyderivation

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.experimental.xor

/** PBKDF2-HMAC-SHA256 with a key of 32 bytes. JavaScript has no JIT here and takes a minute for it. */
class KeyDerivationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("XianKeyDerivation")

    AsyncFunction("pbkdf2Sha256") { password: ByteArray, salt: ByteArray, iterations: Int ->
      deriveKey(password, salt, iterations)
    }
  }
}

/**
 * Done by hand because the system's "PBKDF2WithHmacSHA256" takes characters, not
 * bytes, and exists only since Android 8. One block of the hash is the whole key.
 */
private fun deriveKey(password: ByteArray, salt: ByteArray, iterations: Int): ByteArray {
  val mac = Mac.getInstance("HmacSHA256")
  mac.init(SecretKeySpec(password, mac.algorithm))
  mac.update(salt)
  val block = mac.doFinal(byteArrayOf(0, 0, 0, 1))
  val key = block.copyOf()
  repeat(iterations - 1) {
    mac.update(block)
    mac.doFinal(block, 0)
    for (i in key.indices) key[i] = key[i] xor block[i]
  }
  return key
}
