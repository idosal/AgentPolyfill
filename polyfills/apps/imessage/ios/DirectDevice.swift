import Compression
import CryptoKit
import Foundation
import Security
import UIKit

struct DirectDevice: Codable {
    let binding: String, source: URL, sender: String, material: Data
    #if targetEnvironment(simulator)
    private typealias Key = P256.KeyAgreement.PrivateKey
    private func key() throws -> Key { try Key(rawRepresentation:material) }
    #else
    private typealias Key = SecureEnclave.P256.KeyAgreement.PrivateKey
    private func key() throws -> Key { try Key(dataRepresentation:material) }
    #endif
    private static func query(_ account:String) -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"Messages MCP direct v1",kSecAttrAccount as String:account]
    }
    private static func get(_ account:String) throws -> Data? {
        var q=query(account); q[kSecReturnData as String]=true
        var result:CFTypeRef?
        let status=SecItemCopyMatching(q as CFDictionary,&result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data=result as? Data else { throw DirectError.local }
        return data
    }
    private static func add(_ account:String,_ data:Data) throws {
        var q=query(account)
        q[kSecValueData as String]=data
        q[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(q as CFDictionary,nil)
        if status == errSecDuplicateItem, try get(account) == data { return }
        guard status == errSecSuccess else { throw DirectError.invalid }
    }
    private static func pinSlot(_ account:String, _ source:URL) -> String {
        return account+"/pinned/"+source.absoluteString
    }
    static func pinnedSender(_ account:String, _ source:URL) throws -> String? {
        let current=try get(pinSlot(account,source)) ?? get(account+"/source/"+source.absoluteString)
        return current.flatMap { String(data:$0,encoding:.utf8) }
    }
    private static func setPin(_ offer:DirectOffer, _ account:String, replacing expected:String?) throws {
        let slot=pinSlot(account,offer.source)
        let old=try pinnedSender(account,offer.source)
        if old==offer.sender { return }
        guard old==expected else { throw DirectError.invalid }
        // Migrate the immutable v1 pin, then compare its reviewed value in the Keychain update.
        let initial=Data((old ?? offer.sender).utf8)
        var q=query(slot)
        q[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        q[kSecValueData as String]=initial
        q[kSecAttrGeneric as String]=initial
        let inserted=SecItemAdd(q as CFDictionary,nil)
        guard inserted==errSecSuccess || inserted==errSecDuplicateItem else { throw DirectError.local }
        if try get(slot)==Data(offer.sender.utf8) { return }
        guard let expected else { throw DirectError.invalid }
        var match=query(slot)
        match[kSecAttrGeneric as String]=Data(expected.utf8)
        let next=Data(offer.sender.utf8)
        let changes=[kSecAttrGeneric as String:next,kSecValueData as String:next]
        guard SecItemUpdate(match as CFDictionary,changes as CFDictionary)==errSecSuccess else { throw DirectError.invalid }
    }
    static func lookup(_ account:String,_ binding:String) throws -> Self {
        guard let data=try get(account+"/"+binding),
              let base=try? JSONDecoder().decode(Self.self,from:data),
              let pin=try pinnedSender(account,base.source) else { throw DirectError.unknownDevice }
        if base.sender==pin { return base }
        guard let newer=try get(account+"/"+binding+"/"+pin) else { throw DirectError.unknownDevice }
        let device=try JSONDecoder().decode(Self.self,from:newer)
        guard device.sender==pin, device.binding==binding, device.source==base.source else { throw DirectError.invalid }
        return device
    }
    init(_ offer:DirectOffer) throws {
        binding=offer.binding; source=offer.source; sender=offer.sender
        #if targetEnvironment(simulator)
        material=Key().rawRepresentation
        #else
        material=try Key().dataRepresentation
        #endif
    }
    static func enroll(_ offer:DirectOffer,_ account:String,replacing reviewed:String? = nil) throws -> String {
        try offer.validate()
        let old=try pinnedSender(account,offer.source)
        guard old==nil || old==offer.sender || old==reviewed else { throw DirectError.invalid }
        var slot=account+"/"+offer.binding
        if let prior=try get(slot) {
            let base=try JSONDecoder().decode(Self.self,from:prior)
            guard base.source==offer.source else { throw DirectError.invalid }
            if base.sender != offer.sender { slot += "/"+offer.sender }
        }
        if try get(slot)==nil { try add(slot,try JSONEncoder().encode(Self(offer))) }
        try setPin(offer,account,replacing:reviewed)
        let device=try lookup(account,offer.binding)
        guard device.sender==offer.sender else { throw DirectError.invalid }
        let point=try device.key().publicKey.x963Representation.direct64
        let key=SymmetricKey(data:try device.shared())
        let proof=HMAC<SHA256>.authenticationCode(for:Data(("confirm\n"+offer.challenge).utf8),using:key)
        return ["Connect MCP Direct",offer.challenge,point,Data(proof).direct64].joined(separator:" ")
    }
    func shared() throws -> Data {
        guard let raw=Data(direct64:sender) else { throw DirectError.invalid }
        let privateKey=try key()
        let agreed=try privateKey.sharedSecretFromKeyAgreement(with:P256.KeyAgreement.PublicKey(x963Representation:raw))
        let context=["Messages direct v1",binding,source.absoluteString,sender,privateKey.publicKey.x963Representation.direct64].joined(separator:"\n")
        let result=agreed.hkdfDerivedSymmetricKey(using:SHA256.self,salt:Data(binding.utf8),sharedInfo:Data(context.utf8),outputByteCount:32)
        return result.withUnsafeBytes { Data($0) }
    }
}

extension DirectCard {
    static func templates() throws -> DirectTemplates {
        guard let bytes=NSDataAsset(name:"DirectRenderer",bundle:Bundle(for:MessagesViewController.self))?.data,
              bytes.count>4 else { throw DirectError.local }
        let length=bytes.prefix(4).reduce(0) { $0*256+Int($1) }
        guard (1...4*1024*1024).contains(length) else { throw DirectError.local }
        var output=[UInt8](repeating:0,count:length+1)
        let count=bytes.withUnsafeBytes { buf in
            compression_decode_buffer(&output,length+1,buf.bindMemory(to:UInt8.self).baseAddress!+4,bytes.count-4,nil,COMPRESSION_ZLIB)
        }
        guard count==length else { throw DirectError.local }
        return try JSONDecoder().decode(DirectTemplates.self,from:Data(output.prefix(count)))
    }
}
