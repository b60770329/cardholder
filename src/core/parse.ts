export interface Parsed { title?: string; fields: Record<string, string> }

const EMAIL = /[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/;
const PHONE = /(?:\+|\b)\d[\d\s().\-–]{7,}\d/g;
const SITE = /(?:https?:\/\/)?(?:www\.)?[a-zа-я0-9-]+(?:\.[a-zа-я0-9-]+)*\.(?:ru|com|net|org|рф|su|io|info|biz|by|kz|ua|uz|pro|dev|app|shop|online|store|me|eu|de|uk)(?![a-zа-я0-9.])(?:\/\S*)?/i;
const COMPANY = /(?:^|[\s«"(])(?:ООО|ОАО|ЗАО|ПАО|АО|ИП|ТОО|ЧП|LLC|Ltd|Inc|GmbH|Corp|Company|Компания|Группа|Холдинг|Банк|Студия|Агентство|Клиника|Завод|Фирма)(?=$|[\s».",)])/i;
const POSITION = /директор|менеджер|руководител|начальник|специалист|инженер|бухгалтер|юрист|адвокат|дизайнер|разработчик|программист|консультант|врач|архитектор|президент|основател|заместител|представител|агент(?!ств)|мастер|эксперт|аналитик|manager|director|engineer|designer|developer|founder|consultant|head of|\b(?:ceo|cto|cfo)\b|\blead\b|officer|\bsales\b/i;
const ADDRESS = /(?:^|[\s,])(?:ул|г|д|оф|пр|пр-т|пер|стр|корп|кв|наб|ш)\.\s?|улица|проспект|переулок|площадь|шоссе|набережная|бульвар|офис|\bstreet\b|\bavenue\b|\boffice\b|\d{6}\s*,/i;
const LABEL = /(?:^|\s)(?:тел|моб|факс|e-?mail|почта|сайт|web|tel|mob|phone|fax|[tmewтмф])\s*[.:]+/gi;
const WORD = /^[А-ЯЁA-Z](?:[а-яёa-z]+|[А-ЯЁA-Z]+)(?:-[А-ЯЁA-Z][а-яёА-ЯЁa-zA-Z]+)?$/;

const nice = (s: string) => s.replace(/(^|[\s-])(\p{L})(\p{L}*)/gu, (_, a, b, c) => a + b.toUpperCase() + c.toLowerCase());

export function parseBusinessCard(text: string): Parsed {
  const fields: Record<string, string> = {};
  let title: string | undefined;
  const rest: string[] = [], address: string[] = [];

  for (const raw of text.split('\n')) {
    const line = raw.replace(/[|_~*]+/g, ' ').replace(/\s+/g, ' ').trim();
    let l = line;
    const mail = l.match(EMAIL);
    if (mail) { fields.email ??= mail[0].replace(/\s/g, '').toLowerCase(); l = l.replace(mail[0], ' '); }
    for (const p of l.match(PHONE) ?? []) {
      const n = p.replace(/\D/g, '').length;
      if (n < 10 || n > 15) continue;
      if (!fields.phone) fields.phone = p.trim(); else fields.phone2 ??= p.trim();
      l = l.replace(p, ' ');
    }
    const site = l.match(SITE);
    if (site) { fields.site ??= site[0].toLowerCase(); l = l.replace(site[0], ' '); }
    if (l !== line) l = l.replace(LABEL, ' ').replace(/^[\s,;:./-]+|[\s,;:/-]+$/g, '').trim();
    if (l.length > 1) rest.push(l);
  }

  for (const l of rest) {
    const words = l.split(' ');
    if (ADDRESS.test(l)) address.push(l);
    else if (!fields.company && COMPANY.test(l)) fields.company = l;
    else if (!fields.position && POSITION.test(l)) fields.position = l;
    else if (!title && words.length >= 2 && words.length <= 4 && words.every((w) => WORD.test(w))) title = nice(l);
  }
  if (address.length) fields.address = address.join(', ').replace(/,\s*,/g, ',');
  return { title, fields };
}
