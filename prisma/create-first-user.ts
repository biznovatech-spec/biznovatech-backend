import 'dotenv/config'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { hashPassword } from '../src/auth/password'
import { email, text } from '../src/common/validation'
import { ensureOrganization } from './organization'

const db = new PrismaClient()
const account = z.strictObject({ name: text(100), email })
const passwordRule = z.string().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(128, 'La contraseña admite 128 caracteres como máximo.')

// La salida de readline se descarta para que la contraseña nunca aparezca en pantalla.
let echo = true
const output = new Writable({ write(chunk, _encoding, done) { if (echo) process.stdout.write(chunk); done() } })

async function run() {
  if (await db.user.count()) throw new Error('Ya existen usuarios. Crea los demás desde Equipo en la aplicación.')
  const terminal = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY })
  const lines = terminal[Symbol.asyncIterator]()
  const ask = async (label: string, hidden = false) => {
    terminal.setPrompt(hidden ? '' : label)
    if (hidden) process.stdout.write(label)
    echo = !hidden
    terminal.prompt()
    const answer = await lines.next()
    if (hidden) process.stdout.write('\n')
    echo = true
    if (answer.done) throw new Error('Operación cancelada.')
    return answer.value
  }
  try {
    const data = account.parse({ name: await ask('Nombre: '), email: await ask('Correo: ') })
    const password = passwordRule.parse(await ask('Contraseña (no se muestra, mínimo 12 caracteres): ', true))
    if (password !== await ask('Repite la contraseña: ', true)) throw new Error('Las contraseñas no coinciden.')
    const passwordHash = await hashPassword(password)
    await db.$transaction(async (tx) => {
      const { org, partner } = await ensureOrganization(tx)
      if (await tx.user.count()) throw new Error('Ya existen usuarios. No se creó la cuenta.')
      const user = await tx.user.create({ data: { ...data, orgId: org.id, roleId: partner.id, passwordHash } })
      console.log(`Cuenta de socio creada: ${user.email}`)
    }, { timeout: 20000 })
  } finally {
    terminal.close()
  }
}

void run().catch((error) => {
  console.error(error instanceof z.ZodError ? error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`.trim()).join('\n') : error.message)
  process.exitCode = 1
}).finally(() => db.$disconnect())
