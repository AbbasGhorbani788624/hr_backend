export const formatDate = (value) => {
  if (value == null || value === "") return null;

  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
};

export const parseDate = (value) => {
  if (value == null || value === "") return null;

  return new Date(`${value}T00:00:00.000Z`);
};