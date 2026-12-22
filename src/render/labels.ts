/**
 * Подписи листа v3.1 (концепт docs/tz-v3/concept-v3.1.md): графы основной надписи, листы, спецификация,
 * окно «Вид А», лайтбокс, палитра. Нейтральные служебные подписи без новых фактов о владельце —
 * факты берутся из content/site.json и content/certificates.json. Копирайтер может перенести их в site.json.
 */
import type { Localized } from '../content/schema.ts';

const L = (ru: string, en: string): Localized => ({ ru, en });

export const LABELS = {
  // листы и поле подшивки
  'sheet.label': L('Лист', 'Sheet'),
  'sheet.of': L('Лист / Листов', 'Sheet / Sheets'),
  'sheet.nav': L('Листы', 'Sheets'),
  'sheet.who': L('Кто', 'Who'),
  'sheet.contacts': L('Контакты', 'Contact'),
  // основная надпись
  'stamp.aria': L('Основная надпись', 'Title block'),
  'stamp.birth': L('Дата рожд.', 'Date of birth'),
  'stamp.education': L('Образование', 'Education'),
  'stamp.role': L('Роль', 'Role'),
  'stamp.scale': L('Масштаб', 'Scale'),
  // технические требования (навыки)
  'techreq.title': L('Технические требования', 'Technical requirements'),
  'techreq.sub': L('(что умею)', '(skills)'),
  // маршрут
  'route.transition': L('от образования к практике', 'from education to practice'),
  'route.docs': L('Документы об образовании', 'Education documents'),
  // спецификация
  'spec.title': L('Спецификация. Документы об образовании', 'Specification. Education documents'),
  'spec.basis': L('по мотивам ГОСТ 2.106', 'after GOST 2.106'),
  'spec.colPos': L('Поз.', 'Item'),
  'spec.colDoc': L('Документ', 'Document'),
  'spec.colName': L('Наименование · вид · организация', 'Title · type · issuer'),
  'spec.colDate': L('Период / дата · часов', 'Period / date · hours'),
  'spec.hours': L('ч', 'h'),
  'spec.qualification': L('Квалификация', 'Qualification'),
  'spec.open': L('Открыть документ', 'Open document'),
  'spec.group.main': L('Основное образование', 'Primary education'),
  'spec.group.pk': L('Повышение квалификации', 'Advanced training'),
  'spec.group.prof': L('Профессиональное обучение', 'Vocational training'),
  'spec.group.add': L('Дополнительное образование', 'Further education'),
  'spec.group.other': L('Экспертная работа и участие', 'Expert work and participation'),
  // лайтбокс
  'lb.close': L('Закрыть', 'Close'),
  'lb.prev': L('Предыдущий документ', 'Previous document'),
  'lb.next': L('Следующий документ', 'Next document'),
  'lb.pdf': L('Открыть PDF', 'Open PDF'),
  'lb.count': L('{n} из {total}', '{n} of {total}'),
  // проекты
  'projects.title': L('Пет-проекты', 'Pet projects'),
  'projects.colName': L('Наименование', 'Title'),
  'projects.colStatus': L('Статус', 'Status'),
  'projects.show': L('Показать в окне «Вид А»', 'Show in View A'),
  'projects.allCount': L('Все проекты ({n})', 'All projects ({n})'),
  // окно «Вид А»
  'view.title': L('Вид А', 'View A'),
  'view.scale': L('(1:50)', '(1:50)'),
  'view.alt': L('высота вида: {m} м', 'view altitude: {m} m'),
  'view.pad': L('площадка', 'helipad'),
  'view.aria': L('Вид А: трёхмерная сцена — дрон взлетает с площадки и набирает высоту по мере прокрутки. Модель временная', 'View A: 3D scene — the drone takes off from the pad and climbs as you scroll. Temporary model'),
  // шапка и визитка
  'card.open': L('Визитка', 'Card'),
  'card.close': L('Закрыть визитку', 'Close card'),
  'card.title': L('Визитка', 'Business card'),
  // палитра
  'theme.label': L('Палитра', 'Palette'),
  'theme.auto': L('авто по времени суток', 'auto by time of day'),
  'theme.day': L('день', 'day'),
  'theme.twilight': L('сумерки', 'twilight'),
  'theme.night': L('ночь', 'night'),
  // подвал
  'footer.mail': L('почта', 'email'),
  'footer.code': L('код', 'code'),
  'footer.file': L('файл', 'file'),
} as const satisfies Record<string, Localized>;

export type LabelKey = keyof typeof LABELS;

/** Подписи выносок сцены в окне «Вид А» (ключи без префикса: ctx.t('scene.leader.*'), docs/requests/scene.md). */
export const SCENE_LABELS = {
  'scene.leader.pad': L('площадка', 'helipad'),
  'scene.leader.cloudBase': L('нижняя кромка облаков 300 м', 'cloud base 300 m'),
  'scene.leader.cloudTop': L('верхняя кромка облаков 700 м', 'cloud tops 700 m'),
} as const satisfies Record<string, Localized>;
