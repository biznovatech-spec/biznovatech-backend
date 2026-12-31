import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Put, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { DocumentKind } from '@prisma/client'
import { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { audit } from '../audit/audit'
import { Database } from '../common/database'
import { BodyDto, found, id, text, Validate } from '../common/validation'
import { FileStorage, fileFormat, LocalFileStorage, MAX_FILE_BYTES } from './file-storage'

const reference = z.preprocess((value) => value === '' || value === undefined ? null : value, id.nullable())
const form = z.strictObject({ title: text(), kind: z.enum(DocumentKind), projectId: reference, clientId: reference })
const select = {
  id: true, title: true, kind: true, filename: true, mime: true, size: true, createdAt: true, updatedAt: true, clientId: true, projectId: true,
  client: { select: { name: true } }, project: { select: { name: true } }, uploader: { select: { name: true } },
}

@Injectable()
class DocumentsService {
  constructor(private readonly db: Database, private readonly files: FileStorage) {}

  list(actor: Actor) {
    return this.db.document.findMany({ where: { orgId: actor.orgId, innovationResource: null }, select, orderBy: { createdAt: 'desc' } })
  }

  private async links(actor: Actor, body: z.output<typeof form>) {
    if (body.clientId) found(await this.db.client.findFirst({ where: { orgId: actor.orgId, id: body.clientId }, select: { id: true } }))
    if (body.projectId) {
      const project = found(await this.db.project.findFirst({ where: { orgId: actor.orgId, id: body.projectId }, select: { clientId: true } }))
      if (body.clientId && project.clientId !== body.clientId) throw new BadRequestException('El proyecto pertenece a otro cliente.')
    }
  }

  async upload(actor: Actor, body: z.output<typeof form>, file: Express.Multer.File) {
    const format = fileFormat(file)
    await this.links(actor, body)
    const storageKey = await this.files.save(file.buffer)
    try {
      return await this.db.$transaction(async (db) => {
        const doc = await db.document.create({ select, data: {
          ...body, ...format, orgId: actor.orgId, uploaderId: actor.id, storageKey, size: file.size,
        } })
        await audit(db, actor, 'document', doc.id, 'CREATED', doc.title)
        return doc
      })
    } catch (error) {
      await this.files.remove(storageKey)
      throw error
    }
  }

  async edit(actor: Actor, docId: string, body: z.output<typeof form>) {
    await this.links(actor, body)
    return this.db.$transaction(async (db) => {
      const doc = await db.document.update({ where: { orgId: actor.orgId, id: docId, innovationResource: null }, data: body, select })
      await audit(db, actor, 'document', doc.id, 'UPDATED', doc.title)
      return doc
    })
  }

  async download(actor: Actor, docId: string) {
    const doc = found(await this.db.document.findFirst({ where: { orgId: actor.orgId, id: docId, innovationResource: null } }))
    const stream = await this.files.read(doc.storageKey).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') throw new NotFoundException('El archivo no está disponible.')
      throw error
    })
    const filename = encodeURIComponent(doc.filename).replace(/['()*]/g, (value) => `%${value.charCodeAt(0).toString(16)}`)
    return new StreamableFile(stream as import('node:stream').Readable, { type: doc.mime, length: doc.size, disposition: `attachment; filename*=UTF-8''${filename}` })
  }
}

@ApiTags('Documentación')
@ApiCookieAuth('m3_access')
@Controller('documents')
class DocumentsController {
  constructor(private readonly service: DocumentsService) {}
  @Get() @Require('documents.read')
  list(@Current() actor: Actor) { return this.service.list(actor) }
  @Post() @Require('documents.write')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file', 'title', 'kind'], properties: { file: { type: 'string', format: 'binary' }, title: { type: 'string' }, kind: { type: 'string', enum: Object.values(DocumentKind) }, clientId: { type: 'string' }, projectId: { type: 'string' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fileSize: MAX_FILE_BYTES, fields: 4, fieldSize: 2000 } }))
  upload(@Current() actor: Actor, @Body(new Validate(form)) body: z.output<typeof form>, @UploadedFile() file: Express.Multer.File) { return this.service.upload(actor, body, file) }
  @Put(':id') @Require('documents.write')
  edit(@Current() actor: Actor, @Param('id', new Validate(id)) docId: string, @BodyDto(form) body: z.output<typeof form>) { return this.service.edit(actor, docId, body) }
  @Get(':id/download') @Require('documents.read')
  download(@Current() actor: Actor, @Param('id', new Validate(id)) docId: string) { return this.service.download(actor, docId) }
}

@Module({ controllers: [DocumentsController], providers: [DocumentsService, { provide: FileStorage, useClass: LocalFileStorage }], exports: [FileStorage] })
export class DocumentsModule {}
