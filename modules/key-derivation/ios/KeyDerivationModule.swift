import CommonCrypto
import ExpoModulesCore

/// PBKDF2-HMAC-SHA256 with a key of 32 bytes. JavaScript has no JIT here and takes a minute for it.
public final class KeyDerivationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("XianKeyDerivation")

    AsyncFunction("pbkdf2Sha256") { (password: Data, salt: Data, iterations: UInt32) -> Data in
      var key = Data(count: Int(CC_SHA256_DIGEST_LENGTH))
      let keyLength = key.count
      let status = key.withUnsafeMutableBytes { key in
        password.withUnsafeBytes { password in
          salt.withUnsafeBytes { salt in
            CCKeyDerivationPBKDF(
              CCPBKDFAlgorithm(kCCPBKDF2),
              password.bindMemory(to: CChar.self).baseAddress, password.count,
              salt.bindMemory(to: UInt8.self).baseAddress, salt.count,
              CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), iterations,
              key.bindMemory(to: UInt8.self).baseAddress, keyLength
            )
          }
        }
      }
      guard status == kCCSuccess else {
        throw Exception(name: "KeyDerivationFailed", description: "The system could not derive a key (\(status)).")
      }
      return key
    }
  }
}
