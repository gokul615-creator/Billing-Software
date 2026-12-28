import { CategoryDTO } from '../../shared/types/api';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';

export const categoryService = {
  async list(): Promise<CategoryDTO[]> {
    const db = getDb();
    const rows = await db.category.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { products: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isActive: r.isActive,
      productCount: r._count.products,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  },

  async create(input: { name: string; description: string }): Promise<CategoryDTO> {
    const db = getDb();
    const row = await db.category.create({
      data: {
        name: input.name,
        description: input.description,
      },
    });
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      productCount: 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  },

  async update(input: {
    id: number;
    name: string;
    description: string;
    isActive?: boolean;
  }): Promise<CategoryDTO> {
    const db = getDb();
    const existing = await db.category.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Category not found');
    }

    const row = await db.category.update({
      where: { id: input.id },
      data: {
        name: input.name,
        description: input.description,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: { _count: { select: { products: true } } },
    });

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      productCount: row._count.products,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  },

  async delete(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const existing = await db.category.findUnique({ where: { id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Category not found');
    }

    await db.$transaction(async (tx) => {
      await tx.product.updateMany({
        where: { categoryId: id },
        data: { categoryId: null },
      });
      await tx.category.delete({ where: { id } });
    });

    return { deleted: true };
  },
};
