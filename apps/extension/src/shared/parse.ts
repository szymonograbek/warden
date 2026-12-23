export class BadMessage extends Error {}

export type Parser<Value> = (value: unknown) => Value;
export type Parsed<P> = P extends Parser<infer Value> ? Value : never;

export const text: Parser<string> = (value) => {
  if (typeof value !== 'string') throw new BadMessage('Expected a text');
  return value;
};

export const flag: Parser<boolean> = (value) => {
  if (typeof value !== 'boolean') throw new BadMessage('Expected true or false');
  return value;
};

export const count: Parser<number> = (value) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new BadMessage('Expected a count');
  return value;
};

export const oneOf = <const Options extends readonly string[]>(...options: Options): Parser<Options[number]> => (value) => {
  const found = options.find((option) => option === value);
  if (found === undefined) throw new BadMessage(`Expected one of ${options.join(', ')}`);
  return found;
};

export const listOf = <Value>(entry: Parser<Value>): Parser<Value[]> => (value) => {
  if (!Array.isArray(value)) throw new BadMessage('Expected a list');
  return value.map((item: unknown) => entry(item));
};

export const orNull = <Value>(present: Parser<Value>): Parser<Value | null> => (value) => (value === null ? null : present(value));

export const optional = <Value>(present: Parser<Value>): Parser<Value | undefined> => (value) => (value === undefined ? undefined : present(value));

export const textsByName: Parser<Record<string, string>> = (value) => {
  if (typeof value !== 'object' || value === null) throw new BadMessage('Expected texts by name');
  return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, text(entry)]));
};

export const record = <Fields extends Record<string, Parser<unknown>>>(fields: Fields): Parser<{ [Name in keyof Fields]: Parsed<Fields[Name]> }> => (value) => {
  if (typeof value !== 'object' || value === null) throw new BadMessage('Expected a record');
  const source = new Map<string, unknown>(Object.entries(value));
  const read = Object.entries(fields).map(([name, parse]) => [name, parse(source.get(name))]);
  return Object.fromEntries(read) as { [Name in keyof Fields]: Parsed<Fields[Name]> };
};
