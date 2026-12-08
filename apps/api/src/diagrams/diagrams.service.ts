import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDiagramDto } from './dto/create-diagram.dto';
import { UpdateDiagramDto } from './dto/update-diagram.dto';

@Injectable()
export class DiagramsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateDiagramDto) {
    return this.prisma.diagram.create({
      data: {
        title: dto.title ?? 'Новая диаграмма',
        data: dto.data as object,
      },
      select: { id: true, title: true, data: true, createdAt: true, updatedAt: true },
    });
  }

  async findOne(id: string) {
    const diagram = await this.prisma.diagram.findUnique({
      where: { id },
      select: { id: true, title: true, data: true, createdAt: true, updatedAt: true },
    });
    if (!diagram) throw new NotFoundException('Диаграмма не найдена');
    return diagram;
  }

  async update(id: string, dto: UpdateDiagramDto) {
    const exists = await this.prisma.diagram.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Диаграмма не найдена');

    return this.prisma.diagram.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.data !== undefined ? { data: dto.data as object } : {}),
      },
      select: { id: true, title: true, data: true, createdAt: true, updatedAt: true },
    });
  }
}
