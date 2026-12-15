import { describe, expect, it } from 'vitest'
import { assertPublicHost, isPrivateIp } from '@/lib/ssrf'
describe('SSRF guard (H6)', () => {
  it('classifies private/reserved addresses', () => {
    for (const ip of ['127.0.0.1','10.0.0.5','172.16.1.1','192.168.1.1','169.254.169.254','100.64.0.1','::1','fd00::1','fe80::1','::ffff:127.0.0.1','0.0.0.0','224.0.0.1']) expect(isPrivateIp(ip)).toBe(true)
    for (const ip of ['8.8.8.8','1.1.1.1','196.201.214.10']) expect(isPrivateIp(ip)).toBe(false)
  })
  it('rejects localhost and literal private hosts without DNS', async () => {
    await expect(assertPublicHost('localhost')).resolves.toBe(false)
    await expect(assertPublicHost('169.254.169.254')).resolves.toBe(false)
    await expect(assertPublicHost('printer.local')).resolves.toBe(false)
  })
})
