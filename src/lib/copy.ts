import { APP_CONFIG } from '../config/appConfig';
import type { BrandMode, CopyTone, CyclePrediction, DailyLog } from '../types/cycle';

export function getBrandTitle(name: string, brandMode: BrandMode): string {
  const cleanName = name.trim() || APP_CONFIG.defaultRecipientName;
  if (brandMode === 'discreet') return 'Bloom';
  if (brandMode === 'classic') return APP_CONFIG.appName;
  if (cleanName === 'Friend') return APP_CONFIG.appName;
  return `${cleanName}'s ${APP_CONFIG.appName}`;
}

export function getGreeting(name: string, tone: CopyTone = 'warm_cheeky'): string {
  const cleanName = name.trim() || APP_CONFIG.defaultRecipientName;
  const hour = new Date().getHours();

  if (tone === 'sassy_funny') {
    if (hour < 12) return `Rise & shine, ${cleanName}`;
    if (hour < 17) return `Afternoon check-in, ${cleanName}`;
    return `After hours, ${cleanName}`;
  }
  if (tone === 'sweet_cozy') {
    if (hour < 12) return `Good morning, ${cleanName}`;
    if (hour < 17) return `Hope today feels gentle, ${cleanName}`;
    return `Sweet evening, ${cleanName}`;
  }

  if (hour < 12) return `Good morning, ${cleanName}`;
  if (hour < 17) return `Hey ${cleanName}`;
  if (hour < 21) return `Cozy evening, ${cleanName}`;
  return `Starry night, ${cleanName}`;
}

export interface DailyPepNote {
  title: string;
  body: string;
}

export function getDailyPepNote(
  prediction: CyclePrediction,
  todayLog: DailyLog | undefined,
  name: string,
  customNote?: string,
  tone: CopyTone = 'warm_cheeky'
): DailyPepNote {
  const who = name.trim() || APP_CONFIG.defaultRecipientName;

  if (customNote && customNote.trim().length > 0 && prediction.currentCycleDay === null) {
    return { title: `A note for ${who}`, body: customNote.trim() };
  }

  // Symptom-reactive notes
  if (todayLog) {
    if (todayLog.symptoms.includes('Cramps')) {
      if (tone === 'sassy_funny') {
        return {
          title: 'Uterus is loud today',
          body: `Cramps logged, ${who}. Cancel any unnecessary plans and deploy the heating pad immediately.`,
        };
      }
      if (tone === 'sweet_cozy') {
        return {
          title: 'Extra softness today',
          body: `Sending warm tea and cozy blanket energy for those cramps, ${who}. Take it slow.`,
        };
      }
      return {
        title: 'Heating pad jurisdiction',
        body: `Cramps logged, ${who}. Official prescription: warm blanket, zero chores, and hydration with snacks.`,
      };
    }
    if (todayLog.symptoms.includes('Cravings')) {
      if (tone === 'sweet_cozy') {
        return {
          title: 'Honor the cravings',
          body: 'Your body is asking for extra comfort fuel today—treat yourself kindly.',
        };
      }
      return {
        title: 'Snack diplomacy',
        body: 'Your body has submitted a formal request for dessert. Frankly, the calendar agrees.',
      };
    }
    if (todayLog.symptoms.includes('Headache') || todayLog.symptoms.includes('Fatigue')) {
      return {
        title: 'Low-battery mode',
        body: `Go easy on yourself today, ${who}. Screens down, water up, early bedtime approved.`,
      };
    }
  }

  if (prediction.currentPhase === 'pregnancy') {
    return {
      title: `Week ${prediction.pregnancyWeek ?? 0} magic`,
      body: customNote?.trim() || `Growing a whole tiny human, ${who}. Rest whenever you feel like it.`,
    };
  }

  if (prediction.currentCycleDay === null) {
    return {
      title: `Ready when you are, ${who}`,
      body: 'Log your last period in the Calendar or import your cycle export in Profile.',
    };
  }

  if (prediction.currentPhase === null) {
    return { title: 'Listen to how you feel today', body: 'Cycle phase is uncertain. Log your period when it starts and any symptoms you notice.' };
  }

  if (prediction.currentPhase === 'menstrual') {
    if ((prediction.currentCycleDay ?? 1) <= 2) {
      if (tone === 'sassy_funny') {
        return {
          title: 'Do not disturb era',
          body: `Day ${prediction.currentCycleDay}: uterus is doing dramatic renovations. Everyone else can wait.`,
        };
      }
      if (tone === 'sweet_cozy') {
        return {
          title: 'Gentle rest days',
          body: `Day ${prediction.currentCycleDay}, ${who}. Keep things cozy, warm, and unhurried today.`,
        };
      }
      return {
        title: 'Cozy hibernation era',
        body: `Day ${prediction.currentCycleDay}: uterus is doing dramatic renovations. Be extra gentle with yourself today.`,
      };
    }
    return {
      title: 'Slow & steady',
      body: 'Energy is quietly ticking back up. Tea, comfy clothes, and zero rushed decisions.',
    };
  }

  if (prediction.currentPhase === 'ovulation') {
    return {
      title: tone === 'sweet_cozy' ? 'Brightest day of the cycle' : 'Peak celestial glow',
      body: `Ovulation energy is unmatched, ${who}. Confidence is high—go claim whatever is on your list.`,
    };
  }

  if (prediction.currentPhase === 'fertile') {
    return {
      title: 'Magnetic & bright',
      body: 'Estrogen is peaking right now—usually brings sharper focus, extra glow, and social sparkle.',
    };
  }

  if (prediction.currentPhase === 'luteal') {
    if (prediction.isPeriodDelayed && prediction.daysLate > 0) {
      return {
        title: 'Period delayed',
        body: `Cycle Day ${prediction.currentCycleDay ?? '—'} (${prediction.daysLate}d past expected). Cycles naturally shift—log Day 1 whenever flow begins.`,
      };
    }
    if (prediction.daysUntilNextPeriod !== null && prediction.daysUntilNextPeriod <= 4) {
      return {
        title: tone === 'sassy_funny' ? 'Zero nonsense buffer' : 'Pre-period buffer zone',
        body: `Period in ~${prediction.daysUntilNextPeriod} days. Extra patience for yourself and plenty of comfort snacks.`,
      };
    }
    return {
      title: 'Golden wind-down',
      body: 'Progesterone is in charge—great time for nesting, cozy routines, and wrapping up open loops.',
    };
  }

  return {
    title: tone === 'sweet_cozy' ? 'Fresh energy rising' : 'Main character energy loading',
    body: customNote?.trim() || `Follicular phase, ${who}. Fresh slate, rising energy, and clear skies ahead.`,
  };
}

export function getSaveToast(log: DailyLog, name: string): string {
  const who = name.trim() || APP_CONFIG.defaultRecipientName;
  if (log.flow !== 'none' && log.flow !== 'spotting') {
    return `Logged, ${who}. Sending warm tea energy.`;
  }
  if (log.ovulationTest === 'positive') {
    return 'Peak LH saved—fertile window updated.';
  }
  if (log.symptoms.length >= 3) {
    return `Saved ${log.symptoms.length} symptoms. Take it easy today.`;
  }
  if (log.bbtCelsius !== undefined) {
    return `Logged ${log.bbtCelsius}°C. Gold star for morning BBT.`;
  }
  return `Saved, ${who}. Gold star for checking in.`;
}

export interface InsightTickerItem {
  id: string;
  tag: string;
  text: string;
}

export function buildInsightTickerItems(
  prediction: CyclePrediction,
  logs: DailyLog[],
  todayLog: DailyLog | undefined,
  tone: CopyTone = 'warm_cheeky',
  aiTip?: string | null
): InsightTickerItem[] {
  const items: InsightTickerItem[] = [];

  if (aiTip && aiTip.trim()) {
    items.push({
      id: 'gemini-ai',
      tag: 'Kuhu AI',
      text: aiTip.trim(),
    });
  }

  if (prediction.ovulationConfirmedBy === 'bbt_shift' && prediction.ovulationDate) {
    items.push({
      id: 'bbt-shift',
      tag: 'BBT',
      text: `Thermal shift confirmed around ${prediction.ovulationDate}—post-ovulation progesterone rise detected.`,
    });
  } else if (prediction.ovulationConfirmedBy === 'lh_test' && prediction.ovulationDate) {
    items.push({
      id: 'lh-peak',
      tag: 'LH',
      text: `Positive LH surge logged near ${prediction.ovulationDate}—fertile window calibrated.`,
    });
  }

  if (prediction.currentCycleDay !== null) {
    items.push({
      id: 'rhythm',
      tag: 'Pattern',
      text: `Cycle Day ${prediction.currentCycleDay} · Typical cycle ${prediction.averageCycleLength}d (±${prediction.cycleLengthStdDev}d), period ~${prediction.averagePeriodLength}d.`,
    });
  }

  const sleepWithCramps = logs.filter(
    (l) => typeof l.sleepHours === 'number' && l.symptoms.includes('Cramps')
  );
  if (sleepWithCramps.length >= 2) {
    const avg =
      sleepWithCramps.reduce((sum, l) => sum + (l.sleepHours ?? 0), 0) / sleepWithCramps.length;
    items.push({
      id: 'sleep-tip',
      tag: 'Insight',
      text: `Cramp days average ${avg.toFixed(1)}h sleep—winding down 30m earlier helps ease tension.`,
    });
  }

  if (prediction.currentPhase === 'menstrual') {
    items.push({
      id: 'phase-menstrual',
      tag: 'Care',
      text:
        tone === 'sassy_funny'
          ? 'Warm water, dark chocolate, and low expectations are scientifically valid today.'
          : 'Iron-rich greens, ginger tea, and gentle heat help relax uterine cramps.',
    });
  } else if (prediction.currentPhase === 'follicular') {
    items.push({
      id: 'phase-follicular',
      tag: 'Tip',
      text: 'Rising estrogen boosts recovery & focus—great window for heavier workouts or creative sprints.',
    });
  } else if (prediction.currentPhase === 'fertile' || prediction.currentPhase === 'ovulation') {
    items.push({
      id: 'phase-fertile',
      tag: 'Tip',
      text: 'Estrogen & LH crest here—hydration + taking BBT at the same wake time sharpen shift detection.',
    });
  } else if (prediction.currentPhase === 'luteal') {
    items.push({
      id: 'phase-luteal',
      tag: 'Tip',
      text: 'Progesterone nudges resting warmth up slightly—complex carbs & magnesium steady afternoon energy.',
    });
  } else if (prediction.currentPhase === 'pregnancy') {
    items.push({
      id: 'phase-pregnancy',
      tag: 'Care',
      text: 'Small frequent hydration & prenatal support help steady energy across each week.',
    });
  } else {
    items.push({
      id: 'phase-fresh',
      tag: 'Tip',
      text: 'Tap any day in the scrollable strip to log flow, sleep, BBT, or ask Kuhu AI anytime.',
    });
  }

  if (todayLog && todayLog.waterLitres !== undefined && todayLog.waterLitres < 1.5) {
    items.push({
      id: 'water-nudge',
      tag: 'Hydrate',
      text: `${todayLog.waterLitres} L logged so far—a little more water helps ease bloating & fatigue.`,
    });
  } else {
    items.push({
      id: 'privacy-note',
      tag: 'Private',
      text: 'Zero accounts, zero trackers—tap this ticker anytime to ask Kuhu AI or smart-log in plain words.',
    });
  }

  return items;
}
