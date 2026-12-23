//! One ordered list that two regions want to change while their link may be cut.
//!
//! The replication rules come from `crdt-lab`. This crate only adds the network link and the
//! alternative rule where a single leader accepts every write.

use crdt_lab::{ItemId, ListError, MovableListReplica, Operation, ReplicaId, Snapshot};
use serde::Serialize;
use wasm_bindgen::prelude::*;

const LEADER: usize = 0;
const INITIAL_ITEMS: [&str; 4] = ["Harbor", "Forest", "Desert", "Castle"];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum WriteRule {
    /// Region 0 orders every write. The other region must reach it.
    Leader,
    /// Each region accepts writes locally and exchanges operations later.
    EveryRegion,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum WriteOutcome {
    Accepted,
    LeaderUnreachable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RegionView {
    items: Snapshot,
    /// Operations that the other region has not received.
    unsent: usize,
    accepted: u32,
    rejected: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct View {
    regions: Vec<RegionView>,
    connected: bool,
    same_state: bool,
}

struct Region {
    replica: MovableListReplica,
    outbox: Vec<Operation>,
    accepted: u32,
    rejected: u32,
}

/// Two regions, one list and the link between them.
#[wasm_bindgen]
pub struct TwoRegionList {
    rule: WriteRule,
    regions: [Region; 2],
    connected: bool,
}

impl TwoRegionList {
    fn with_rule(rule: WriteRule) -> Result<Self, ListError> {
        let mut list = Self {
            rule,
            regions: ["frankfurt", "virginia"].map(|name| Region {
                replica: MovableListReplica::new(ReplicaId::new(name)),
                outbox: Vec::new(),
                accepted: 0,
                rejected: 0,
            }),
            connected: true,
        };
        for (index, name) in INITIAL_ITEMS.into_iter().enumerate() {
            let operation =
                list.regions[LEADER]
                    .replica
                    .insert_at(index, ItemId::new(name), name)?;
            list.regions[1].replica.apply(&operation);
        }
        Ok(list)
    }

    fn write(
        &mut self,
        region: usize,
        change: impl FnOnce(&mut MovableListReplica) -> Result<Operation, ListError>,
    ) -> Result<WriteOutcome, ListError> {
        if self.rule == WriteRule::Leader && region != LEADER && !self.connected {
            self.regions[region].rejected += 1;
            return Ok(WriteOutcome::LeaderUnreachable);
        }
        let owner = match self.rule {
            WriteRule::Leader => LEADER,
            WriteRule::EveryRegion => region,
        };
        let operation = change(&mut self.regions[owner].replica)?;
        self.regions[owner].outbox.push(operation);
        self.regions[region].accepted += 1;
        self.deliver();
        Ok(WriteOutcome::Accepted)
    }

    fn deliver(&mut self) {
        if !self.connected {
            return;
        }
        let [left, right] = &mut self.regions;
        for operation in left.outbox.drain(..) {
            right.replica.apply(&operation);
        }
        for operation in right.outbox.drain(..) {
            left.replica.apply(&operation);
        }
    }

    fn same_state(&self) -> bool {
        self.regions[0]
            .replica
            .equivalent_crdt_state(&self.regions[1].replica)
    }

    fn view(&self) -> View {
        View {
            regions: self
                .regions
                .iter()
                .map(|region| RegionView {
                    items: region.replica.snapshot(),
                    unsent: region.outbox.len(),
                    accepted: region.accepted,
                    rejected: region.rejected,
                })
                .collect(),
            connected: self.connected,
            same_state: self.same_state(),
        }
    }
}

#[wasm_bindgen]
impl TwoRegionList {
    /// `every_region` selects conflict-free replication instead of a single leader.
    #[wasm_bindgen(constructor)]
    pub fn new(every_region: bool) -> Result<Self, JsValue> {
        Self::with_rule(if every_region {
            WriteRule::EveryRegion
        } else {
            WriteRule::Leader
        })
        .map_err(js_error)
    }

    /// Moves an item and returns whether the write was accepted.
    pub fn move_item(&mut self, region: usize, item: &str, index: usize) -> Result<bool, JsValue> {
        check_region(region)?;
        self.write(region, |list| list.move_to_index(&ItemId::new(item), index))
            .map(|outcome| outcome == WriteOutcome::Accepted)
            .map_err(js_error)
    }

    /// Removes an item and returns whether the write was accepted.
    pub fn remove_item(&mut self, region: usize, item: &str) -> Result<bool, JsValue> {
        check_region(region)?;
        self.write(region, |list| list.delete(&ItemId::new(item)))
            .map(|outcome| outcome == WriteOutcome::Accepted)
            .map_err(js_error)
    }

    /// Cuts or restores the link. Waiting operations are delivered when it returns.
    pub fn set_connected(&mut self, connected: bool) {
        self.connected = connected;
        self.deliver();
    }

    /// Current state of both regions as JSON.
    pub fn view_json(&self) -> Result<String, JsValue> {
        serde_json::to_string(&self.view()).map_err(|error| JsValue::from_str(&error.to_string()))
    }
}

fn check_region(region: usize) -> Result<(), JsValue> {
    if region < 2 {
        Ok(())
    } else {
        Err(JsValue::from_str("unknown region"))
    }
}

fn js_error(error: ListError) -> JsValue {
    JsValue::from_str(&format!("{error:?}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(list: &TwoRegionList, region: usize) -> Vec<String> {
        list.regions[region]
            .replica
            .visible_items()
            .into_iter()
            .map(|item| item.value)
            .collect()
    }

    fn move_item(
        list: &mut TwoRegionList,
        region: usize,
        item: &str,
        index: usize,
    ) -> WriteOutcome {
        list.write(region, |replica| {
            replica.move_to_index(&ItemId::new(item), index)
        })
        .unwrap()
    }

    #[test]
    fn a_connected_follower_writes_through_the_leader() {
        let mut list = TwoRegionList::with_rule(WriteRule::Leader).unwrap();
        assert_eq!(move_item(&mut list, 1, "Castle", 0), WriteOutcome::Accepted);
        assert_eq!(order(&list, 0), ["Castle", "Harbor", "Forest", "Desert"]);
        assert!(list.same_state());
    }

    #[test]
    fn a_cut_off_follower_rejects_writes_and_the_leader_continues() {
        let mut list = TwoRegionList::with_rule(WriteRule::Leader).unwrap();
        list.set_connected(false);
        assert_eq!(
            move_item(&mut list, 1, "Castle", 0),
            WriteOutcome::LeaderUnreachable
        );
        assert_eq!(move_item(&mut list, 0, "Desert", 0), WriteOutcome::Accepted);
        assert_eq!(order(&list, 1), INITIAL_ITEMS);
        list.set_connected(true);
        assert_eq!(order(&list, 1), ["Desert", "Harbor", "Forest", "Castle"]);
        assert!(list.same_state());
    }

    #[test]
    fn both_regions_accept_writes_and_agree_after_the_link_returns() {
        let mut list = TwoRegionList::with_rule(WriteRule::EveryRegion).unwrap();
        list.set_connected(false);
        assert_eq!(move_item(&mut list, 0, "Harbor", 3), WriteOutcome::Accepted);
        assert_eq!(move_item(&mut list, 1, "Castle", 0), WriteOutcome::Accepted);
        assert!(!list.same_state());
        list.set_connected(true);
        assert!(list.same_state());
        assert_eq!(order(&list, 0), order(&list, 1));
        assert_eq!(order(&list, 0), ["Castle", "Forest", "Desert", "Harbor"]);
    }

    #[test]
    fn concurrent_moves_of_one_item_keep_a_single_copy() {
        let mut list = TwoRegionList::with_rule(WriteRule::EveryRegion).unwrap();
        list.set_connected(false);
        move_item(&mut list, 0, "Forest", 0);
        move_item(&mut list, 1, "Forest", 3);
        list.set_connected(true);
        assert!(list.same_state());
        let copies = order(&list, 0)
            .iter()
            .filter(|item| *item == "Forest")
            .count();
        assert_eq!(copies, 1);
    }
}
