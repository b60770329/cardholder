export type CardType = 'business' | 'loyalty' | 'document';
export type Side = 'front' | 'back';
export const SIDES: Side[] = ['front', 'back'];

export interface Code { text: string; format: string }

export interface Card {
  id: string;
  type: CardType;
  title: string;
  fields: Record<string, string>;
  note: string;
  code?: Code;
  favorite: boolean;
  images: Partial<Record<Side, string>>;
  thumb?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FieldDef { key: string; label: string; input?: 'tel' | 'email' | 'url' | 'date' }

export const TYPES: Record<CardType, { one: string; many: string; title: string; fields: FieldDef[] }> = {
  business: {
    one: 'Визитка', many: 'Визитки', title: 'Имя',
    fields: [
      { key: 'company', label: 'Компания' }, { key: 'position', label: 'Должность' },
      { key: 'phone', label: 'Телефон', input: 'tel' }, { key: 'phone2', label: 'Второй телефон', input: 'tel' },
      { key: 'email', label: 'Почта', input: 'email' }, { key: 'site', label: 'Сайт', input: 'url' },
      { key: 'address', label: 'Адрес' },
    ],
  },
  loyalty: {
    one: 'Скидочная', many: 'Скидочные', title: 'Магазин',
    fields: [{ key: 'number', label: 'Номер карты' }],
  },
  document: {
    one: 'Документ', many: 'Документы', title: 'Название',
    fields: [
      { key: 'number', label: 'Номер' }, { key: 'holder', label: 'Владелец' },
      { key: 'issued', label: 'Дата выдачи', input: 'date' }, { key: 'expires', label: 'Действует до', input: 'date' },
    ],
  },
};
export const TYPE_KEYS = Object.keys(TYPES) as CardType[];

export function newCard(type: CardType): Card {
  const now = Date.now();
  return { id: crypto.randomUUID(), type, title: '', fields: {}, note: '', favorite: false, images: {}, createdAt: now, updatedAt: now };
}

export function matches(card: Card, query: string): boolean {
  const norm = (s: string) => s.toLowerCase().replaceAll('ё', 'е');
  const hay = norm([card.title, card.note, card.code?.text ?? '', ...Object.values(card.fields)].join('\n'));
  const digits = hay.replace(/[^\d\n]/g, '');
  return norm(query).split(/\s+/).filter(Boolean).every((w) => {
    const d = w.replace(/[()+-]/g, '');
    return hay.includes(w) || (/^\d{3,}$/.test(d) && digits.includes(d));
  });
}
