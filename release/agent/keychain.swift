import Foundation
import Security

// 只从标准输入接收令牌，避免出现在参数或配置文件。
let args = CommandLine.arguments
guard args.count == 3 else { exit(2) }
let query:[String:Any] = [kSecClass as String:kSecClassGenericPassword,
    kSecAttrService as String:"Sparkle Hub Agent", kSecAttrAccount as String:args[2]]
var status:OSStatus
switch args[1] {
case "read":
    var read = query
    read[kSecReturnData as String] = true
    var item:CFTypeRef?
    status = SecItemCopyMatching(read as CFDictionary,&item)
    if let data = item as? Data { FileHandle.standardOutput.write(data) }
case "save":
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard data.count >= 32 else { exit(3) }
    let value = [kSecValueData as String:data]
    status = SecItemUpdate(query as CFDictionary,value as CFDictionary)
    if status == errSecItemNotFound {
        status = SecItemAdd(query.merging(value){_,v in v} as CFDictionary,nil)
    }
case "forget":
    status = SecItemDelete(query as CFDictionary)
default: exit(2)
}
if status != errSecSuccess { fputs("钥匙串错误 \(status)\n",stderr); exit(1) }
