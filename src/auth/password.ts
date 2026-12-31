import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
const parameters = { N: 32768, r: 8, p: 3, maxmem: 40 * 1024 * 1024 }

function key(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, parameters, (error, value) => error ? reject(error) : resolve(value))
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `scrypt:${salt.toString('hex')}:${(await key(password, salt)).toString('hex')}`
}

export async function validPassword(password: string, hash?: string) {
  const [, salt, expected] = hash?.split(':') ?? ['', '0'.repeat(32), '0'.repeat(128)]
  const actual = await key(password, Buffer.from(salt, 'hex'))
  const reference = Buffer.from(expected, 'hex')
  return Boolean(hash) && reference.length === actual.length && timingSafeEqual(reference, actual)
}

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
