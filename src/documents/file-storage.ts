import { BadRequestException, Injectable } from '@nestjs/common'
import { mkdir, open, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { config } from '../config/runtime'

export const MAX_FILE_BYTES = 12 * 1024 * 1024
const formats = [
  { extension: '.pdf', mime: 'application/pdf', prefix: Buffer.from('%PDF-') },
  { extension: '.png', mime: 'image/png', prefix: Buffer.from('89504e470d0a1a0a', 'hex') },
  { extension: '.jpg', mime: 'image/jpeg', prefix: Buffer.from('ffd8ff', 'hex') },
]

export function fileFormat(file: Express.Multer.File | undefined) {
  const format = file && formats.find(({ prefix, mime }) => file.mimetype === mime && file.buffer.subarray(0, prefix.length).equals(prefix))
  if (!file || file.size < 12 || file.size > MAX_FILE_BYTES || !format) throw new BadRequestException('Sube un PDF, PNG o JPEG de hasta 12 MB.')
  const name = file.originalname.split(/[\\/]/).pop()!.replace(/[\p{C}]+/gu, '').replace(/\.[^.]*$/, '').slice(0, 105).trim() || 'documento'
  return { mime: format.mime, filename: name + format.extension }
}

export abstract class FileStorage {
  abstract save(data: Buffer): Promise<string>
  abstract read(key: string): Promise<NodeJS.ReadableStream>
  abstract remove(key: string): Promise<void>
}

@Injectable()
export class LocalFileStorage implements FileStorage {
  private readonly root = resolve(config.UPLOAD_DIR)
  private path(key: string) {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Clave de almacenamiento no válida.')
    return resolve(this.root, key)
  }
  async save(data: Buffer) {
    const key = randomUUID()
    await mkdir(this.root, { recursive: true })
    await writeFile(this.path(key), data, { flag: 'wx', mode: 0o600 })
    return key
  }
  async read(key: string) {
    const handle = await open(this.path(key), 'r')
    return handle.createReadStream()
  }
  async remove(key: string) { await rm(this.path(key), { force: true }) }
}
