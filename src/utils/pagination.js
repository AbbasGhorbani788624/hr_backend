const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

export const getPagination = (query = {}) => {
  const page = Math.max(parseInt(query.page) || DEFAULT_PAGE, 1);

  const limit = Math.min(
    Math.max(parseInt(query.limit) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

export const getPaginationMeta = (total, page, limit) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
  hasNextPage: page * limit < total,
  hasPreviousPage: page > 1,
});

export const buildQuery = (query = {}, searchableFields = []) => {
  const { page, limit, skip } = getPagination(query);

  const {
    search,
    sortBy = "createdAt",
    sortOrder = "desc",
    ...filters
  } = query;

  const where = {};

  if (search && searchableFields.length) {
    where.OR = searchableFields.map((field) => ({
      [field]: {
        contains: search,
      },
    }));
  }

  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      where[key] = value;
    }
  });

  return {
    page,
    limit,
    skip,
    take: limit,
    where,

    orderBy: {
      [sortBy]: sortOrder === "asc" ? "asc" : "desc",
    },
  };
};
