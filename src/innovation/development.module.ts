import { Controller, Get, Module, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import type { z } from 'zod'
import { Current, Require, type Actor } from '../auth/session'
import { BodyDto, id, Validate } from '../common/validation'
import { budgetForm, columnsForm, commentForm, deployForm, moveForm, productForm, productStatus, qualityForm, releaseForm, roadmapForm, sprintForm, workForm } from './development.dto'
import { DevelopmentService } from './development.service'

const ProductId = () => Param('product', new Validate(id))
const RowId = () => Param('row', new Validate(id))
const ReleaseId = () => Param('release', new Validate(id))

@ApiTags('Innovación · Desarrollo') @ApiCookieAuth('m3_access')
@Controller('innovation/products')
class ProductsController {
  constructor(private readonly service: DevelopmentService) {}
  @Get() @Require('innovation.read') list(@Current() actor: Actor) { return this.service.list(actor) }
  @Get(':product') @Require('innovation.read') detail(@Current() actor: Actor, @ProductId() product: string) { return this.service.detail(actor, product) }
  @Post() @Require('innovation.read', 'innovation.develop')
  create(@Current() actor: Actor, @BodyDto(productForm) data: z.output<typeof productForm>) { return this.service.save(actor, data) }
  @Put(':product') @Require('innovation.read', 'innovation.develop')
  edit(@Current() actor: Actor, @ProductId() product: string, @BodyDto(productForm) data: z.output<typeof productForm>) { return this.service.save(actor, data, product) }
  @Patch(':product/status') @Require('innovation.read', 'innovation.develop')
  status(@Current() actor: Actor, @ProductId() product: string, @BodyDto(productStatus) data: z.output<typeof productStatus>) { return this.service.status(actor, product, data.status) }
  @Put(':product/columns') @Require('innovation.read', 'innovation.develop')
  columns(@Current() actor: Actor, @ProductId() product: string, @BodyDto(columnsForm) data: z.output<typeof columnsForm>) { return this.service.columns(actor, product, data) }
  @Post(':product/roadmap') @Require('innovation.read', 'innovation.develop')
  addRoadmap(@Current() actor: Actor, @ProductId() product: string, @BodyDto(roadmapForm) data: z.output<typeof roadmapForm>) { return this.service.roadmap(actor, product, data) }
  @Put(':product/roadmap/:row') @Require('innovation.read', 'innovation.develop')
  editRoadmap(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(roadmapForm) data: z.output<typeof roadmapForm>) { return this.service.roadmap(actor, product, data, row) }
  @Post(':product/work') @Require('innovation.read', 'innovation.develop')
  addWork(@Current() actor: Actor, @ProductId() product: string, @BodyDto(workForm) data: z.output<typeof workForm>) { return this.service.work(actor, product, data) }
  @Put(':product/work/:row') @Require('innovation.read', 'innovation.develop')
  editWork(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(workForm) data: z.output<typeof workForm>) { return this.service.work(actor, product, data, row) }
  @Patch(':product/work/:row/column') @Require('innovation.read', 'innovation.develop')
  moveWork(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(moveForm) data: z.output<typeof moveForm>) { return this.service.work(actor, product, data, row) }
  @Post(':product/sprints') @Require('innovation.read', 'innovation.sprints')
  addSprint(@Current() actor: Actor, @ProductId() product: string, @BodyDto(sprintForm) data: z.output<typeof sprintForm>) { return this.service.sprint(actor, product, data) }
  @Put(':product/sprints/:row') @Require('innovation.read', 'innovation.sprints')
  editSprint(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(sprintForm) data: z.output<typeof sprintForm>) { return this.service.sprint(actor, product, data, row) }
  @Post(':product/quality') @Require('innovation.read', 'innovation.develop')
  addQuality(@Current() actor: Actor, @ProductId() product: string, @BodyDto(qualityForm) data: z.output<typeof qualityForm>) { return this.service.quality(actor, product, data) }
  @Put(':product/quality/:row') @Require('innovation.read', 'innovation.develop')
  editQuality(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(qualityForm) data: z.output<typeof qualityForm>) { return this.service.quality(actor, product, data, row) }
  @Post(':product/budgets') @Require('innovation.read', 'innovation.budget')
  addBudget(@Current() actor: Actor, @ProductId() product: string, @BodyDto(budgetForm) data: z.output<typeof budgetForm>) { return this.service.budget(actor, product, data) }
  @Put(':product/budgets/:row') @Require('innovation.read', 'innovation.budget')
  editBudget(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(budgetForm) data: z.output<typeof budgetForm>) { return this.service.budget(actor, product, data, row) }
  @Post(':product/releases') @Require('innovation.read', 'innovation.deploy')
  addRelease(@Current() actor: Actor, @ProductId() product: string, @BodyDto(releaseForm) data: z.output<typeof releaseForm>) { return this.service.release(actor, product, data) }
  @Put(':product/releases/:row') @Require('innovation.read', 'innovation.deploy')
  editRelease(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string, @BodyDto(releaseForm) data: z.output<typeof releaseForm>) { return this.service.release(actor, product, data, row) }
  @Post(':product/releases/:release/deployments') @Require('innovation.read', 'innovation.deploy')
  addDeployment(@Current() actor: Actor, @ProductId() product: string, @ReleaseId() release: string, @BodyDto(deployForm) data: z.output<typeof deployForm>) { return this.service.deploy(actor, product, release, data) }
  @Put(':product/releases/:release/deployments/:row') @Require('innovation.read', 'innovation.deploy')
  editDeployment(@Current() actor: Actor, @ProductId() product: string, @ReleaseId() release: string, @RowId() row: string, @BodyDto(deployForm) data: z.output<typeof deployForm>) { return this.service.deploy(actor, product, release, data, row) }
  @Get(':product/work/:row/comments') @Require('innovation.read')
  taskComments(@Current() actor: Actor, @ProductId() product: string, @RowId() row: string) { return this.service.comments(actor, product, row) }
  @Post(':product/comments') @Require('innovation.read')
  comment(@Current() actor: Actor, @ProductId() product: string, @BodyDto(commentForm) data: z.output<typeof commentForm>) { return this.service.comment(actor, product, data) }
}

@Module({ controllers: [ProductsController], providers: [DevelopmentService] })
export class DevelopmentModule {}
