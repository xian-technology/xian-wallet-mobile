Pod::Spec.new do |s|
  s.name = "XianKeyDerivation"
  s.version = "1.0.0"
  s.summary = "PBKDF2 with the system's own crypto"
  s.homepage = "https://github.com/xian-technology/xian-wallet-mobile"
  s.license = "Apache-2.0"
  s.author = "Xian"
  s.source = { git: "" }
  s.platforms = { ios: "16.4" }
  s.swift_version = "5.9"
  s.static_framework = true
  s.dependency "ExpoModulesCore"
  s.source_files = "*.swift"
end
