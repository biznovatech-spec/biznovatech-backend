import { BadRequestException, Body, Controller, Get, Module, NotFoundException, Param, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import type { Readable } from 'node:stream'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, found, id, notes, text, Validate } from '../common/validation'
import { DocumentsModule } from '../documents/documents.module'
import { FileStorage, fileFormat, MAX_FILE_BYTES } from '../documents/file-storage'
import { demand, ideaScope, optionalUrl, productFor } from './shared'

const kinds = z.enum(['idea', 'product'])
type Target = z.output<typeof kinds>
const metadata = z.strictObject({ title: text(), kind: text(85) })
const form = metadata.extend({ content: notes, url: optionalUrl }).refine((item) => item.content || item.url, 'Incluye contenido o un enlace.')
const select = { id: true, title: true, kind: true, content: true, url: true, createdAt: true, document: { select: { filename: true, size: true } } } as const

@ApiTags('Innovación · Recursos') @ApiCookieAuth('m3_access')
@Controller('innovation/resources')
@Require('innovation.read')
class ResourcesController {
  constructor(private readonly db: Database, private readonly files: FileStorage) {}

  private async parent(actor: Actor, kind: Target, record: string, write = false) {
    if (kind === 'idea') {
      if (write) demand(actor, 'innovation.ideas')
      found(await this.db.innovationIdea.findFirst({ where: {
        ...ideaScope(actor), id: record,
        ...(write ? { authors: { some: { userId: actor.id } }, status: { in: ['DRAFT', 'CHANGES', 'POSTPONED', 'REJECTED'] } } : {}),
      } }))
      return { ideaId: record }
    }
    if (write) demand(actor, 'innovation.develop')
    await productFor(this.db, actor, record)
    return { productId: record }
  }
  @Get(':kind/:id')
  async list(@Current() actor: Actor, @Param('kind', new Validate(kinds)) kind: Target, @Param('id', new Validate(id)) record: string) {
    const parent = await this.parent(actor, kind, record)
    return this.db.innovationResource.findMany({ where: parent, select, orderBy: { createdAt: 'desc' } })
  }
  @Post(':kind/:id')
  async add(@Current() actor: Actor, @Param('kind', new Validate(kinds)) kind: Target, @Param('id', new Validate(id)) record: string, @BodyDto(form) data: z.output<typeof form>) {
    const parent = await this.parent(actor, kind, record, true)
    return this.db.$transaction(async (db) => {
      const item = await db.innovationResource.create({ data: { ...data, ...parent }, select })
      await audit(db, actor, 'innovation-resource', item.id, 'CREATED', item.title, { kind, recordId: record })
      return item
    })
  }
  @Post(':kind/:id/file')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file', 'title', 'kind'], properties: { file: { type: 'string', format: 'binary' }, title: { type: 'string' }, kind: { type: 'string' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fileSize: MAX_FILE_BYTES, fields: 2, fieldSize: 2000 } }))
  async upload(@Current() actor: Actor, @Param('kind', new Validate(kinds)) kind: Target, @Param('id', new Validate(id)) record: string,
    @Body(new Validate(metadata)) data: z.output<typeof metadata>, @UploadedFile() file: Express.Multer.File) {
    const parent = await this.parent(actor, kind, record, true)
    const format = fileFormat(file)
    const storageKey = await this.files.save(file.buffer)
    try {
      return await this.db.$transaction(async (db) => {
        const doc = await db.document.create({ data: { title: data.title, kind: 'CORPORATE', orgId: actor.orgId, uploaderId: actor.id, storageKey, ...format, size: file.size } })
        const item = await db.innovationResource.create({ data: { ...data, ...parent, documentId: doc.id }, select })
        await audit(db, actor, 'innovation-resource', item.id, 'CREATED', item.title, { kind, recordId: record })
        return item
      })
    } catch (error) {
      await this.files.remove(storageKey)
      throw error
    }
  }
  @Get(':kind/:id/:item/download')
  async download(@Current() actor: Actor, @Param('kind', new Validate(kinds)) kind: Target, @Param('id', new Validate(id)) record: string,
    @Param('item', new Validate(id)) itemId: string) {
    const parent = await this.parent(actor, kind, record)
    const row = found(await this.db.innovationResource.findFirst({ where: { ...parent, id: itemId, document: { orgId: actor.orgId } }, include: { document: true } }))
    if (!row.document) throw new BadRequestException('Solo se pueden descargar archivos adjuntos.')
    const file = row.document
    const stream = await this.files.read(file.storageKey).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') throw new NotFoundException('El archivo no está disponible.')
      throw error
    })
    const name = encodeURIComponent(file.filename).replace(/['()*]/g, (value) => `%${value.charCodeAt(0).toString(16)}`)
    return new StreamableFile(stream as Readable, { type: file.mime, length: file.size, disposition: `attachment; filename*=UTF-8''${name}` })
  }
}

@Module({ imports: [DocumentsModule], controllers: [ResourcesController] })
export class ResourcesModule {}
