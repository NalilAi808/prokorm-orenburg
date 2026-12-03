(() => {
  const supplyForm = document.querySelector('#feed-calculator');
  if (!supplyForm) return;
  const get = (id) => document.getElementById(id);
  const recipes = JSON.parse(get('mix-recipes').textContent);
  const feeding = JSON.parse(get('feed-programs').textContent);
  const math = globalThis.ProKormFeed;
  const format = (value) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 }).format(value);
  const range = (low, high = low) => high === low ? format(low) : `${format(low)}–${format(high)}`;
  const supplyFields = ['calc-heads', 'calc-age', 'calc-days', 'calc-rate', 'calc-bag', 'calc-unit', 'calc-program'];
  const mixFields = ['mix-recipe', 'mix-mass'];
  const resetError = (id, fields) => { get(id).hidden = true; get(id).textContent = ''; fields.forEach((field) => get(field).setAttribute('aria-invalid', 'false')); };
  function number(id, label, { integer = false, optional = false, max = 1_000_000 } = {}) {
    const field = get(id);
    const raw = field.value.trim().replace(',', '.');
    if (!raw && optional) return null;
    const value = Number(raw);
    if (!(integer ? /^\d+$/ : /^\d+(?:\.\d{1,3})?$/).test(raw) || !Number.isFinite(value) || value <= 0 || value > max) {
      field.setAttribute('aria-invalid', 'true'); field.focus();
      throw new Error(`${label}: введите ${integer ? 'целое ' : ''}число больше нуля, не более ${format(max)}${integer ? '.' : ', до трёх знаков после запятой.'}`);
    }
    return value;
  }
  function showError(id, error) { get(id).textContent = error.message; get(id).hidden = false; }
  function invalidate(prefix, message) {
    get(prefix + '-result').hidden = true;
    get(prefix + '-placeholder').hidden = false;
    get(prefix + '-placeholder').textContent = message;
    if (prefix === 'calc') { get('calc-breakdown').hidden = true; get('calc-products').replaceChildren(); get('calc-day-rows').replaceChildren(); }
  }
  const tabs = [...document.querySelectorAll('[data-calculator-mode]')];
  tabs.forEach((button) => button.addEventListener('click', () => {
    const mode = button.dataset.calculatorMode;
    get('supply-panel').hidden = mode !== 'supply'; get('mix-panel').hidden = mode !== 'mix';
    tabs.forEach((tab) => { const active = tab === button; tab.classList.toggle('is-active', active); tab.setAttribute('aria-pressed', String(active)); });
  }));
  const animalButtons = [...document.querySelectorAll('[data-calc-animal]')];
  const makerButtons = [...document.querySelectorAll('[data-feed-maker]')];
  const methodButtons = [...document.querySelectorAll('[data-feed-method]')];
  const params = new URLSearchParams(location.search);
  let makerId = feeding.manufacturers.some((m) => m.id === params.get('manufacturer')) ? params.get('manufacturer') : 'mega';
  let animalId = feeding.groups.some((g) => g.id === params.get('animal')) ? params.get('animal') : makerId === 'ramenskiy' ? 'turkeys' : makerId === 'glazovskiy' ? 'broilers' : feeding.groups[0].id;
  let method = 'program';
  let periodUnit = 'day';
  const maker = () => feeding.manufacturers.find((m) => m.id === makerId);
  const group = () => feeding.groups.find((item) => item.id === animalId);
  const variants = () => (group().variants || []).filter((v) => !v.manufacturers || v.manufacturers.includes(makerId));
  const selectedVariant = () => variants().find((item) => item.id === get('calc-variant-' + animalId).value);
  const choices = () => feeding.profiles.filter((p) => p.manufacturerId === makerId && p.animalId === animalId && (p.variantId || null) === (selectedVariant()?.id || null));
  const profile = () => choices().find((p) => p.id === get('calc-program').value);
  const groupName = () => group().label + (selectedVariant() ? ' · ' + selectedVariant().label : '');
  const resetSupply = () => { resetError('calc-error', supplyFields); invalidate('calc', 'Параметры изменены. Нажмите «Рассчитать запас».'); };
  function setOptions(select, list, keepValue) {
    select.replaceChildren();
    list.forEach((item) => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.label; select.append(option); });
    select.value = list.some((item) => item.id === keepValue) ? keepValue : list[0]?.id || '';
  }
  function updateControls({ resetValues = false, chooseMethod = false, rebuildPrograms = false, resetPeriod = false } = {}) {
    for (const item of feeding.groups.filter((item) => item.variants)) {
      const select = get('calc-variant-' + item.id);
      const list = (item.variants || []).filter((v) => !v.manufacturers || v.manufacturers.includes(makerId));
      const show = item.id === animalId && list.length > 0;
      get('calc-variant-field-' + item.id).hidden = !show; select.disabled = !show;
      setOptions(select, list, select.value);
    }
    if (rebuildPrograms) setOptions(get('calc-program'), choices(), get('calc-program').value);
    const current = profile();
    if (chooseMethod) method = current ? 'program' : 'manual';
    if (!current) method = 'manual';
    const automatic = method === 'program';
    const limit = current ? math.bounds(current) : null;
    const weekly = automatic && limit.unit === 'week';
    if (resetValues) {
      get('calc-age').value = ''; get('calc-rate').value = '';
      get('calc-unit').value = group().manualUnit || 'g';
    }
    const nextPeriodUnit = weekly ? 'week' : 'day';
    if (resetPeriod || nextPeriodUnit !== periodUnit) get('calc-days').value = weekly ? '1' : '7';
    periodUnit = nextPeriodUnit;
    get('calc-program-field').hidden = !choices().length; get('calc-program').disabled = !choices().length;
    makerButtons.forEach((button) => { const active = button.dataset.feedMaker === makerId; button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active)); });
    animalButtons.forEach((button) => {
      const active = button.dataset.calcAnimal === animalId;
      button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
    });
    methodButtons.forEach((button) => {
      const active = button.dataset.feedMethod === method;
      button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
      button.disabled = button.dataset.feedMethod === 'program' && !current;
    });
    const needsAge = automatic && limit.unit !== 'none';
    get('calc-age-field').hidden = !needsAge; get('calc-age').disabled = !needsAge;
    get('calc-age').required = needsAge;
    get('calc-rate-field').hidden = automatic; get('calc-rate').disabled = automatic; get('calc-rate').required = !automatic;
    get('calc-unit-field').hidden = automatic; get('calc-unit').disabled = automatic;
    get('calc-age-label').textContent = weekly ? 'Номер первой недели выращивания' : 'Возраст в первый день расчёта, дней';
    get('calc-days-label').textContent = weekly ? 'Полных недель для расчёта' : 'Запас на сколько дней';
    get('days-help').textContent = weekly ? 'Каждая выбранная неделя считается целиком, по 7 дней. Для неполной недели используйте свой расход.' : 'Включая первый день расчёта.';
    get('age-help').textContent = needsAge ? `${weekly ? 'Недели программы' : 'Возраст в днях'}: ${limit.max === null ? 'от ' + limit.min : limit.min + '–' + limit.max}. ${weekly ? 'Номер недели не переводится в дни возраста.' : 'Указывайте дни, не недели.'}` : '';
    get('calc-scope').textContent = automatic
      ? `${maker().label}. ${current.notice}`
      : `${groupName()}. ${selectedVariant()?.manualNote || group().manualNote || 'Введите расход выбранного корма по инструкции или фактическому потреблению.'}`;
    get('calc-source-line').hidden = !automatic;
    if (current) {
      get('calc-source').setAttribute('href', current.sourcePageUrl);
      get('calc-source-date').textContent = 'Сверено с источником ' + current.reviewedOn.split('-').reverse().join('.');
    }
    resetSupply();
    get('calc-placeholder').textContent = automatic ? (needsAge ? 'Укажите возраст, поголовье и срок расчёта.' : 'Укажите поголовье взрослых индеек-несушек и срок.') : 'Добавьте суточный расход и нажмите «Рассчитать запас».';
  }
  makerButtons.forEach((button) => button.addEventListener('click', () => {
    if (button.dataset.feedMaker === makerId) return;
    makerId = button.dataset.feedMaker; updateControls({ resetValues: true, chooseMethod: true, rebuildPrograms: true });
  }));
  animalButtons.forEach((button) => button.addEventListener('click', () => {
    if (button.dataset.calcAnimal === animalId) return;
    animalId = button.dataset.calcAnimal; updateControls({ resetValues: true, chooseMethod: true, rebuildPrograms: true });
  }));
  for (const item of feeding.groups.filter((item) => item.variants)) get('calc-variant-' + item.id).addEventListener('change', () => updateControls({ resetValues: true, chooseMethod: true, rebuildPrograms: true }));
  get('calc-program').addEventListener('change', () => updateControls({ resetValues: true, chooseMethod: true }));
  methodButtons.forEach((button) => button.addEventListener('click', () => {
    if (button.disabled || button.dataset.feedMethod === method) return;
    method = button.dataset.feedMethod; updateControls({ resetValues: true });
  }));
  supplyForm.addEventListener('input', resetSupply);
  supplyForm.addEventListener('change', resetSupply);
  // Values do not carry across species or directions of production.
  updateControls({ resetValues: true, chooseMethod: true, rebuildPrograms: true });
  function fieldError(id, message) {
    get(id).setAttribute('aria-invalid', 'true'); get(id).focus(); throw new Error(message);
  }
  function renderBreakdown(result, bag) {
    const products = get('calc-products');
    for (const item of result.items) {
      const card = document.createElement('div'); card.className = 'calculator-purchase';
      const title = document.createElement('h4'); title.textContent = item.name;
      const period = document.createElement('p'); period.textContent = `${format(item.days)} дн. из выбранного периода`;
      const mass = document.createElement('strong'); mass.textContent = `${range(item.totalKg, item.totalKgMax)} кг`;
      card.append(title, period, mass);
      if (bag !== null) {
        const bags = document.createElement('p'); bags.textContent = `${format(item.bags)} меш. × ${format(bag)} кг${result.isRange ? ' на верхнюю границу' : ''}; остаток ${range(item.leftoverKg, item.leftoverKgMax)} кг`;
        card.append(bags);
      }
      products.append(card);
    }
    for (const item of result.rows) {
      const row = document.createElement('tr');
      for (const text of [format(item.day), item.feedName, range(item.grams, item.gramsMax), range(item.totalKg, item.totalKgMax)]) {
        const cell = document.createElement('td'); cell.textContent = text; row.append(cell);
      }
      get('calc-day-rows').append(row);
    }
    get('calc-detail-label').textContent = result.ageUnit === 'week' ? 'Суточные нормы по неделям' : 'Расход по дням';
    get('calc-age-column').textContent = result.ageUnit === 'week' ? 'Неделя выращивания' : result.ageUnit === 'none' ? 'День расчёта' : 'Возраст, дней';
    get('calc-table-caption').textContent = result.ageUnit === 'week' ? 'Норма на сутки в каждой неделе. В итог входит 7 дней за каждую строку.' : 'Суточные значения из выбранной программы. Все выбранные дни входят в итог.';
    get('calc-breakdown').hidden = false;
  }
  supplyForm.addEventListener('submit', (event) => {
    event.preventDefault(); resetError('calc-error', supplyFields);
    invalidate('calc', 'Проверьте введённые данные.');
    try {
      const heads = number('calc-heads', 'Количество голов', { integer: true });
      const days = number('calc-days', 'Период', { integer: true, max: 1000 });
      const bag = number('calc-bag', 'Масса мешка', { optional: true, max: 5000 });
      let result;
      if (method === 'program') {
        const current = profile();
        if (!current) fieldError('calc-program', 'Выберите программу производителя.');
        const limit = math.bounds(current);
        const age = limit.unit === 'none' ? undefined : number('calc-age', limit.unit === 'week' ? 'Номер недели' : 'Возраст', { integer: true, max: 100_000 });
        const unit = limit.unit === 'week' ? 'нед.' : 'дн.';
        if (limit.unit !== 'none' && (age < limit.min || (limit.max !== null && age > limit.max))) fieldError('calc-age', `Для этой программы доступны ${limit.max === null ? 'значения от ' + limit.min : limit.min + '–' + limit.max} ${unit} Для другого возраста выберите подходящую программу или «Свой расход».`);
        if (limit.unit !== 'none' && limit.max !== null && age + days - 1 > limit.max) fieldError('calc-days', `Таблица заканчивается на ${limit.max} ${unit} Можно рассчитать не более ${limit.max - age + 1} ${unit} Уменьшите период или выберите «Свой расход».`);
        result = math.program(current, { heads, age, days, bagKg: bag });
        const interval = limit.unit === 'week' ? `недели ${format(age)}–${format(result.lastDay)} · ${format(days)} полных нед. (${format(result.periodDays)} дн.)` : limit.unit === 'none' ? `${format(days)} дн.` : `возраст ${format(age)}–${format(result.lastDay)} дней включительно · ${format(days)} дн.`;
        get('calc-summary').textContent = `${format(heads)} гол. · ${interval}. ${result.isRange ? 'Результат по нижней и верхней суточным нормам схемы.' : 'Расход по выбранным строкам таблицы производителя.'}`;
        get('calc-daily-label').textContent = 'В среднем на всё поголовье в сутки';
        renderBreakdown(result, bag);
      } else {
        const unit = get('calc-unit').value;
        if (!['g', 'kg'].includes(unit)) fieldError('calc-unit', 'Выберите граммы или килограммы.');
        const rate = number('calc-rate', 'Суточный расход', { max: unit === 'kg' ? 1000 : 1_000_000 });
        const rateGrams = unit === 'kg' ? rate * 1000 : rate;
        result = math.manual({ heads, days, rateGrams, bagKg: bag });
        get('calc-summary').textContent = `${format(heads)} голов × ${format(rate)} ${unit === 'kg' ? 'кг' : 'г'} × ${format(days)} дней${unit === 'g' ? ' ÷ 1000' : ''} = ${format(result.totalKg)} кг.`;
        get('calc-daily-label').textContent = 'На всё поголовье в сутки';
      }
      get('calc-group').textContent = `${maker().label} · ${groupName()}`;
      get('calc-total').textContent = range(result.totalKg, result.totalKgMax);
      get('calc-daily').textContent = range(result.dailyKg, result.dailyKgMax) + ' кг';
      get('calc-bags-row').hidden = bag === null; get('calc-leftover-row').hidden = bag === null;
      get('calc-bags-label').textContent = result.isRange ? 'Мешков на верхнюю границу' : 'Целых мешков';
      get('calc-leftover-label').textContent = result.isRange ? 'Остаток при такой закупке' : 'Остаток после расходования';
      get('calc-bag-note').hidden = bag === null || method !== 'program';
      get('calc-bag-note').textContent = `${result.isRange ? 'Мешки рассчитаны на верхнюю границу расхода' : 'Мешки округлены вверх'} отдельно для каждого корма. Масса мешка в расчёте одинакова для всех позиций.`;
      if (bag !== null) {
        get('calc-bags').textContent = format(result.bags) + ' × ' + format(bag) + ' кг';
        get('calc-leftover').textContent = range(result.leftoverKg, result.leftoverKgMax) + ' кг';
      }
      get('calc-placeholder').hidden = true; get('calc-result').hidden = false;
    } catch (error) { showError('calc-error', error); }
  });
  get('calc-reset').addEventListener('click', () => {
    get('calc-heads').value = '10'; get('calc-days').value = '7'; get('calc-bag').value = '';
    updateControls({ resetValues: true, resetPeriod: true }); get(method === 'program' ? (math.bounds(profile()).unit === 'none' ? 'calc-heads' : 'calc-age') : 'calc-rate').focus();
  });
  const mixForm = get('mix-calculator');
  const invalidateMix = () => invalidate('mix', 'Параметры изменены. Нажмите «Рассчитать замес».');
  mixForm.addEventListener('input', invalidateMix); mixForm.addEventListener('change', invalidateMix);
  mixForm.addEventListener('submit', (event) => {
    event.preventDefault(); resetError('mix-error', mixFields); invalidate('mix', 'Проверьте выбранный рецепт и массу партии.');
    try {
      const recipe = recipes.find((item) => item.id === get('mix-recipe').value);
      if (!recipe) { get('mix-recipe').setAttribute('aria-invalid', 'true'); get('mix-recipe').focus(); throw new Error('Выберите рецепт по номеру БВМК на упаковке.'); }
      const mass = number('mix-mass', 'Масса готовой смеси');
      get('mix-name').textContent = recipe.name;
      for (const ingredient of ['wheat', 'barley', 'bvmk']) {
        get('mix-' + ingredient).textContent = format(mass * recipe[ingredient] / 100) + ' кг';
        get('mix-' + ingredient + '-share').textContent = '(' + format(recipe[ingredient]) + '%)';
      }
      get('mix-total').textContent = format(mass) + ' кг';
      get('mix-placeholder').hidden = true; get('mix-result').hidden = false;
    } catch (error) { showError('mix-error', error); }
  });
})();
