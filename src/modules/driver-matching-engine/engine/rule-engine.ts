import type { ScoredDriver } from "../types/scoring.types";
import type { BusinessRule, RuleContext, RuleResult } from "../types/matching.types";
import { NEW_DRIVER_THRESHOLD_TRIPS } from "../config/scoring.config";

const preferredDriverRule: BusinessRule = {
  name: "preferred_driver_boost",
  priority: 1,
  apply(drivers: ScoredDriver[], context: RuleContext): RuleResult {
    const list = [...drivers];
    if (!context.preferredDriverId) {
      return { modified: false, reason: "no_preferred_driver", drivers: list };
    }
    const index = list.findIndex(
      (driver) => driver.userId === context.preferredDriverId || driver.driverId === context.preferredDriverId,
    );
    if (index === -1) {
      return { modified: false, reason: "preferred_driver_not_in_candidates", drivers: list };
    }
    const [preferred] = list.splice(index, 1);
    list.unshift(preferred);
    return { modified: true, reason: `preferred_driver_${preferred.driverId}_promoted_to_rank_1`, drivers: list };
  },
};

const newDriverGuaranteeRule: BusinessRule = {
  name: "new_driver_guarantee",
  priority: 2,
  apply(drivers: ScoredDriver[], context: RuleContext): RuleResult {
    const list = [...drivers];
    const top5 = list.slice(0, 5);
    const hasNewDriverInTop5 = top5.some((driver) => driver.totalTripsCompleted < NEW_DRIVER_THRESHOLD_TRIPS);
    if (hasNewDriverInTop5) {
      return { modified: false, reason: "new_driver_already_in_top5", drivers: list };
    }
    const newDrivers = list.filter((driver) => driver.totalTripsCompleted < NEW_DRIVER_THRESHOLD_TRIPS);
    if (newDrivers.length === 0) {
      return { modified: false, reason: "no_new_drivers_available", drivers: list };
    }
    const bestNew = newDrivers.reduce((a, b) => (a.finalScore > b.finalScore ? a : b));
    const existingAt5 = list[4];
    if (existingAt5 && bestNew.finalScore > 0) {
      list[4] = bestNew;
      const swapIndex = list.findIndex((driver) => driver.driverId === bestNew.driverId);
      if (swapIndex !== -1 && swapIndex !== 4) {
        list[swapIndex] = existingAt5;
      }
      return { modified: true, reason: `new_driver_${bestNew.driverId}_inserted_at_rank_5`, drivers: list };
    }
    return { modified: false, reason: "new_driver_insertion_failed", drivers: list };
  },
};

const fairnessThrottleRule: BusinessRule = {
  name: "fairness_throttle",
  priority: 3,
  apply(drivers: ScoredDriver[], context: RuleContext): RuleResult {
    let modified = false;
    const list = drivers.map((driver) => {
      if (driver.factorDetails.coolDownActive?.value && driver.finalScore > 0) {
        modified = true;
        return { ...driver, finalScore: driver.finalScore * 0.7 };
      }
      return driver;
    });
    list.sort((a, b) => b.finalScore - a.finalScore);
    return {
      modified,
      reason: modified ? "cooldown_penalty_applied" : "no_cooldown_applied",
      drivers: list,
    };
  },
};

const fleetOwnerRule: BusinessRule = {
  name: "fleet_owner_dedup",
  priority: 0,
  apply(drivers: ScoredDriver[], context: RuleContext): RuleResult {
    if (!context.fleetOwnerOverrides || Object.keys(context.fleetOwnerOverrides).length === 0) {
      return { modified: false, reason: "no_fleet_overrides", drivers };
    }
    return { modified: false, reason: "fleet_rule_applied", drivers };
  },
};

export const BUILT_IN_RULES: BusinessRule[] = [
  fleetOwnerRule,
  preferredDriverRule,
  newDriverGuaranteeRule,
  fairnessThrottleRule,
];

export class RuleEngine {
  private rules: BusinessRule[];

  constructor(rules: BusinessRule[] = BUILT_IN_RULES) {
    this.rules = [...rules].sort((a, b) => a.priority - b.priority);
  }

  addRule(rule: BusinessRule): void {
    this.rules.push(rule);
    this.rules.sort((a, b) => a.priority - b.priority);
  }

  execute(drivers: ScoredDriver[], context: RuleContext): { drivers: ScoredDriver[]; appliedRules: string[] } {
    let current = [...drivers];
    const appliedRules: string[] = [];

    for (const rule of this.rules) {
      const result = rule.apply(current, context);
      if (result.modified) {
        appliedRules.push(result.reason);
      }
      current = result.drivers;
    }

    return { drivers: current, appliedRules };
  }
}

export const ruleEngine = new RuleEngine();
