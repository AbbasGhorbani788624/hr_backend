import { createError } from "../../errors/error.js";

const MAX_TREE_DEPTH = 20;

const categorySelect = {
  id: true,
  companyId: true,
  parentId: true,
  name: true,
  description: true,
  _count: {
    select: {
      children: true,
      competencies: true,
    },
  },
};

const normalizeName = (name) => (typeof name === "string" ? name.trim() : name);

const normalizeDescription = (description) => {
  if (description == null) return null;
  const normalized = description.trim();
  return normalized || null;
};

const mapDatabaseError = (error, foreignKeyError) => {
  if (error?.code === "P2002") {
    throw createError(
      "دسته‌بندی شایستگی با این مشخصات از قبل وجود دارد",
      409,
      "DUPLICATE_COMPETENCY_CATEGORY",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      foreignKeyError?.message ?? "دسته‌بندی والد پیدا نشد یا معتبر نیست",
      foreignKeyError?.statusCode ?? 400,
      foreignKeyError?.code ?? "INVALID_PARENT_CATEGORY",
    );
  }

  if (error?.code === "P2034") {
    throw createError(
      "دسته‌بندی هم‌زمان تغییر کرده است؛ درخواست را دوباره ارسال کنید",
      409,
      "CATEGORY_UPDATE_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "دسته‌بندی شایستگی پیدا نشد",
      404,
      "COMPETENCY_CATEGORY_NOT_FOUND",
    );
  }

  throw error;
};

const findCategory = async (prisma, companyId, id) => {
  const category = await prisma.competencyCategory.findFirst({
    where: { id, companyId },
    select: categorySelect,
  });

  if (!category) {
    throw createError(
      "دسته‌بندی شایستگی پیدا نشد",
      404,
      "COMPETENCY_CATEGORY_NOT_FOUND",
    );
  }

  return category;
};

const categoryReference = (category) =>
  category ? { id: category.id, name: category.name } : null;

const toFlatCategory = (category, categoriesById, childrenByParentId) => ({
  id: category.id,
  companyId: category.companyId,
  parentId: category.parentId,
  name: category.name,
  description: category.description,
  parent: categoryReference(categoriesById.get(category.parentId)),
  children: (childrenByParentId.get(category.id) ?? []).map(categoryReference),
  competencyCount: category._count.competencies,
});

const toTree = (categories) => {
  const nodesById = new Map(
    categories.map((category) => [
      category.id,
      {
        id: category.id,
        companyId: category.companyId,
        parentId: category.parentId,
        name: category.name,
        description: category.description,
        parent: null,
        children: [],
        competencyCount: category._count.competencies,
        childrenTruncated: false,
      },
    ]),
  );
  const childrenByParentId = new Map();

  for (const category of categories) {
    if (!nodesById.has(category.parentId)) continue;
    const siblings = childrenByParentId.get(category.parentId) ?? [];
    siblings.push(category.id);
    childrenByParentId.set(category.parentId, siblings);

    nodesById.get(category.id).parent = categoryReference(
      nodesById.get(category.parentId),
    );
  }

  const visited = new Set();
  const roots = [];

  const addNode = (id, depth) => {
    if (visited.has(id)) return null;

    visited.add(id);
    const node = nodesById.get(id);
    const childIds = childrenByParentId.get(id) ?? [];

    if (depth >= MAX_TREE_DEPTH) {
      node.childrenTruncated = childIds.length > 0;
      return node;
    }

    node.children = childIds
      .map((childId) => addNode(childId, depth + 1))
      .filter(Boolean);

    return node;
  };

  for (const category of categories) {
    if (!nodesById.has(category.parentId)) {
      const root = addNode(category.id, 0);
      if (root) roots.push(root);
    }
  }

  for (const category of categories) {
    if (visited.has(category.id)) continue;
    const root = addNode(category.id, 0);
    if (root) roots.push(root);
  }

  return roots;
};

export const listCompetencyCategories = async (
  fastify,
  companyId,
  { search, view = "tree" } = {},
) => {
  let categories;

  // Tree view with search: fetch matching categories and all their ancestors
  if (search && view === "tree") {
    const matchingCategories = await fastify.prisma.competencyCategory.findMany(
      {
        where: {
          companyId,
          name: {
            contains: search,
            mode: "insensitive",
          },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: categorySelect,
      },
    );

    const categoriesById = new Map(
      matchingCategories.map((category) => [category.id, category]),
    );

    // Start with direct parents of matching categories
    let parentIds = [
      ...new Set(
        matchingCategories.map((category) => category.parentId).filter(Boolean),
      ),
    ];

    // Fetch ancestors level by level until reaching the roots
    while (parentIds.length > 0) {
      const missingParentIds = parentIds.filter(
        (id) => !categoriesById.has(id),
      );

      if (missingParentIds.length === 0) break;

      const parents = await fastify.prisma.competencyCategory.findMany({
        where: {
          companyId,
          id: {
            in: missingParentIds,
          },
        },
        select: categorySelect,
      });

      for (const parent of parents) {
        categoriesById.set(parent.id, parent);
      }

      parentIds = parents.map((parent) => parent.parentId).filter(Boolean);
    }

    categories = [...categoriesById.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
  } else {
    // Normal tree view or flat view
    categories = await fastify.prisma.competencyCategory.findMany({
      where: {
        companyId,
        ...(search
          ? {
              name: {
                contains: search,
                mode: "insensitive",
              },
            }
          : {}),
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: categorySelect,
    });
  }

  // Flat view
  if (view === "flat") {
    const allCategories = search
      ? await fastify.prisma.competencyCategory.findMany({
          where: { companyId },
          select: {
            id: true,
            parentId: true,
            name: true,
          },
        })
      : categories;

    const categoriesById = new Map(
      allCategories.map((category) => [category.id, category]),
    );

    const childrenByParentId = new Map();

    for (const category of allCategories) {
      if (!category.parentId) continue;

      const children = childrenByParentId.get(category.parentId) ?? [];

      children.push(category);
      childrenByParentId.set(category.parentId, children);
    }

    return categories.map((category) =>
      toFlatCategory(category, categoriesById, childrenByParentId),
    );
  }

  return {
    items: toTree(categories),
    maxDepth: MAX_TREE_DEPTH,
  };
};

export const createCompetencyCategory = async (fastify, companyId, input) => {
  const name = normalizeName(input.name);
  if (!name) {
    throw createError("نام دسته‌بندی الزامی است", 400, "INVALID_CATEGORY_NAME");
  }

  if (input.parentId) {
    await findCategory(fastify.prisma, companyId, input.parentId);
  }

  try {
    return await fastify.prisma.competencyCategory.create({
      data: {
        companyId,
        name,
        description: normalizeDescription(input.description),
        parentId: input.parentId ?? null,
      },
      select: categorySelect,
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};

export const updateCompetencyCategory = async (
  fastify,
  companyId,
  id,
  input,
) => {
  try {
    return await fastify.prisma.$transaction(
      async (tx) => {
        await findCategory(tx, companyId, id);
        const data = {};

        if (Object.prototype.hasOwnProperty.call(input, "name")) {
          const name = normalizeName(input.name);
          if (!name) {
            throw createError(
              "نام دسته‌بندی نمی‌تواند خالی باشد",
              400,
              "INVALID_CATEGORY_NAME",
            );
          }
          data.name = name;
        }

        if (Object.prototype.hasOwnProperty.call(input, "description")) {
          data.description = normalizeDescription(input.description);
        }

        if (Object.prototype.hasOwnProperty.call(input, "parentId")) {
          const { parentId } = input;

          if (parentId === id) {
            throw createError(
              "یک دسته‌بندی نمی‌تواند والد خودش باشد",
              400,
              "CATEGORY_CYCLE",
            );
          }

          if (parentId == null) {
            data.parentId = null;
          } else {
            const companyCategories = await tx.competencyCategory.findMany({
              where: { companyId },
              select: { id: true, parentId: true },
            });
            const parentById = new Map(
              companyCategories.map((category) => [
                category.id,
                category.parentId,
              ]),
            );

            if (!parentById.has(parentId)) {
              throw createError(
                "دسته‌بندی والد پیدا نشد یا متعلق به این شرکت نیست",
                400,
                "INVALID_PARENT_CATEGORY",
              );
            }

            const visited = new Set([id]);
            let ancestorId = parentId;

            while (ancestorId) {
              if (visited.has(ancestorId)) {
                throw createError(
                  "تغییر والد باعث ایجاد چرخه در ساختار دسته‌بندی‌ها می‌شود",
                  400,
                  "CATEGORY_CYCLE",
                );
              }

              visited.add(ancestorId);
              ancestorId = parentById.get(ancestorId);
            }

            data.parentId = parentId;
          }
        }

        return tx.competencyCategory.update({
          where: { id, companyId },
          data,
          select: categorySelect,
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    mapDatabaseError(error);
  }
};

export const deleteCompetencyCategory = async (fastify, companyId, id) => {
  try {
    return await fastify.prisma.$transaction(
      async (tx) => {
        const category = await findCategory(tx, companyId, id);

        if (category._count.children > 0 || category._count.competencies > 0) {
          throw createError(
            "حذف این دسته‌بندی به دلیل وجود زیرمجموعه یا شایستگی مرتبط ممکن نیست",
            409,
            "CATEGORY_IN_USE",
          );
        }

        return tx.competencyCategory.delete({
          where: {
            id,
            companyId,
          },
          select: {
            id: true,
            name: true,
          },
        });
      },
      {
        isolationLevel: "Serializable",
      },
    );
  } catch (error) {
    if (error?.code === "P2003" || error?.code === "P2034") {
      throw createError(
        error.code === "P2034"
          ? "دسته‌بندی هم‌زمان تغییر کرده است؛ درخواست را دوباره ارسال کنید"
          : "دسته‌بندی دارای زیرمجموعه یا شایستگی مرتبط است",
        409,
        error.code === "P2034" ? "CATEGORY_UPDATE_CONFLICT" : "CATEGORY_IN_USE",
      );
    }

    mapDatabaseError(error);
  }
};
