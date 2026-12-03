// Planning arithmetic only. Feeding values and supported ages live in content.
(() => {
  const finitePositive = (value, name) => {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`Некорректное значение: ${name}.`);
  };
  const positiveInteger = (value, name) => {
    finitePositive(value, name);
    if (!Number.isSafeInteger(value)) throw new Error(`Нужно целое число: ${name}.`);
  };
  const kilograms = (milligrams) => Number(milligrams) / 1_000_000;
  const milligramsFromGrams = (grams) => BigInt(Math.round(grams * 1000));
  function packaging(totalMilligrams, bagKg) {
    if (bagKg === null) return { bags: null, leftoverKg: null };
    finitePositive(bagKg, 'масса мешка');
    const bagMilligrams = BigInt(Math.round(bagKg * 1_000_000));
    if (bagMilligrams <= 0n) throw new Error('Масса мешка слишком мала.');
    // Integer milligrams keep exact multiples exact, even for large herds.
    const bags = (totalMilligrams + bagMilligrams - 1n) / bagMilligrams;
    return { bags: Number(bags), leftoverKg: kilograms(bags * bagMilligrams - totalMilligrams) };
  }
  function manual({ heads, days, rateGrams, bagKg = null }) {
    positiveInteger(heads, 'поголовье'); positiveInteger(days, 'число дней');
    finitePositive(rateGrams, 'суточный расход');
    const dailyMilligrams = milligramsFromGrams(rateGrams) * BigInt(heads);
    if (dailyMilligrams <= 0n) throw new Error('Суточный расход слишком мал.');
    const totalMilligrams = dailyMilligrams * BigInt(days);
    return { totalKg: kilograms(totalMilligrams), dailyKg: kilograms(dailyMilligrams), ...packaging(totalMilligrams, bagKg) };
  }
  function bounds(profile) {
    const unit = profile.ageUnit || 'day';
    const min = 'minAge' in profile ? profile.minAge : unit === 'week' ? profile.minWeek : profile.minDay;
    const max = 'maxAge' in profile ? profile.maxAge : unit === 'week' ? profile.maxWeek : profile.maxDay;
    return { unit, min, max, stepDays: unit === 'week' ? 7 : 1 };
  }
  function rates(row) {
    const low = row.grams ?? row.gramsMin;
    const high = row.grams ?? row.gramsMax;
    finitePositive(low, 'нижняя граница расхода'); finitePositive(high, 'верхняя граница расхода');
    if (high < low) throw new Error('Границы расхода перепутаны.');
    return { low, high };
  }
  function validateProfile(profile) {
    const limit = bounds(profile);
    if (!['day', 'week', 'none'].includes(limit.unit)) throw new Error(`Unknown age unit: ${profile.id}`);
    const feeds = new Set(profile.feeds.map((f) => f.id));
    if (!feeds.size || feeds.size !== profile.feeds.length) throw new Error(`Invalid feeds: ${profile.id}`);
    const check = (row) => { rates(row); if (!feeds.has(row.feedId)) throw new Error(`Unknown feed: ${profile.id}`); };
    if (limit.unit === 'none') { check(profile.rate); return; }
    positiveInteger(limit.min, 'минимальный возраст');
    if (limit.max !== null && (!Number.isInteger(limit.max) || limit.max < limit.min)) throw new Error(`Invalid ages: ${profile.id}`);
    if (profile.bands) {
      let next = limit.min;
      for (const [index, band] of profile.bands.entries()) {
        check(band);
        if (band.minAge !== next || (band.maxAge === null && index !== profile.bands.length - 1) || (band.maxAge !== null && (!Number.isInteger(band.maxAge) || band.maxAge < band.minAge))) throw new Error(`Gap or overlap: ${profile.id}`);
        next = band.maxAge === null ? null : band.maxAge + 1;
      }
      if (next !== (limit.max === null ? null : limit.max + 1)) throw new Error(`Incomplete bands: ${profile.id}`);
    } else {
      const rows = limit.unit === 'week' ? profile.weekly : profile.daily;
      if (limit.max === null || rows.length !== limit.max - limit.min + 1) throw new Error(`Incomplete table: ${profile.id}`);
      rows.forEach((row, i) => { check(row); if (row[limit.unit === 'week' ? 'week' : 'day'] !== limit.min + i) throw new Error(`Non-contiguous table: ${profile.id}`); });
    }
  }
  function program(profile, { heads, age, days, bagKg = null }) {
    positiveInteger(heads, 'поголовье'); positiveInteger(days, 'период');
    const limit = bounds(profile);
    if (limit.unit !== 'none') positiveInteger(age, 'возраст');
    const firstAge = limit.unit === 'none' ? 1 : age;
    const lastDay = firstAge + days - 1;
    if (limit.unit !== 'none' && (age < limit.min || (limit.max !== null && lastDay > limit.max))) throw new Error('Период выходит за подтверждённые границы программы.');
    const table = limit.unit === 'week' ? profile.weekly : profile.daily;
    const byAge = new Map((table || []).map((row) => [row[limit.unit === 'week' ? 'week' : 'day'], row]));
    const feeds = new Map(profile.feeds.map((feed) => [feed.id, feed]));
    const purchases = new Map();
    const rows = [];
    for (let day = firstAge; day <= lastDay; day++) {
      let row;
      if (limit.unit === 'none') row = profile.rate;
      else if (profile.bands) {
        const matches = profile.bands.filter((b) => day >= b.minAge && (b.maxAge === null || day <= b.maxAge));
        if (matches.length !== 1) throw new Error('Для выбранного возраста нет однозначной нормы.');
        row = matches[0];
      } else row = byAge.get(day);
      if (!row || !feeds.has(row.feedId)) throw new Error('Для одного из периодов нет проверенного значения. Используйте свой расход.');
      const { low, high } = rates(row);
      const feed = feeds.get(row.feedId);
      // Aggregate by feed ID: separate stages of the same feed share bags.
      if (!purchases.has(feed.id)) purchases.set(feed.id, { ...feed, fromDay: day, toDay: day, days: 0, lowMg: 0n, highMg: 0n });
      const item = purchases.get(feed.id);
      item.toDay = day; item.days += limit.stepDays;
      item.lowMg += milligramsFromGrams(low) * BigInt(limit.stepDays);
      item.highMg += milligramsFromGrams(high) * BigInt(limit.stepDays);
      rows.push({ day, feedName: feed.name, grams: low, gramsMax: high, totalKg: low * heads / 1000, totalKgMax: high * heads / 1000 });
    }
    let totalMilligrams = 0n;
    let upperMilligrams = 0n;
    const items = [...purchases.values()].map((item) => {
      const { lowMg, highMg, ...description } = item;
      const itemMilligrams = lowMg * BigInt(heads);
      const itemUpper = highMg * BigInt(heads);
      totalMilligrams += itemMilligrams;
      upperMilligrams += itemUpper;
      const packs = packaging(itemUpper, bagKg);
      return { ...description, totalKg: kilograms(itemMilligrams), totalKgMax: kilograms(itemUpper), ...packs,
        leftoverKgMax: bagKg === null ? null : kilograms(BigInt(packs.bags) * BigInt(Math.round(bagKg * 1_000_000)) - itemMilligrams) };
    });
    const totalKg = kilograms(totalMilligrams);
    const totalKgMax = kilograms(upperMilligrams);
    const periodDays = days * limit.stepDays;
    const bags = bagKg === null ? null : items.reduce((total, item) => total + item.bags, 0);
    const purchasedMg = bagKg === null ? null : BigInt(bags) * BigInt(Math.round(bagKg * 1_000_000));
    return {
      totalKg, totalKgMax, isRange: totalMilligrams !== upperMilligrams, dailyKg: totalKg / periodDays, dailyKgMax: totalKgMax / periodDays,
      firstDay: firstAge, lastDay, ageUnit: limit.unit, periodDays, items, rows, bags,
      leftoverKg: bagKg === null ? null : kilograms(purchasedMg - upperMilligrams),
      leftoverKgMax: bagKg === null ? null : kilograms(purchasedMg - totalMilligrams)
    };
  }
  globalThis.ProKormFeed = Object.freeze({ manual, program, bounds, validateProfile });
})();
