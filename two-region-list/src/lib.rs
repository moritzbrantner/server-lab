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

#[cfg(test)]
mod properties {
    use super::*;
    use proptest::{collection::vec, prelude::*, test_runner::RngSeed};

    #[derive(Clone, Debug)]
    enum Step {
        Move(usize, usize, usize),
        Remove(usize, usize),
        Link(bool),
    }

    fn steps() -> impl Strategy<Value = Vec<Step>> {
        let item = 0..INITIAL_ITEMS.len();
        vec(
            prop_oneof![
                6 => (0..2usize, item.clone(), 0..INITIAL_ITEMS.len()).prop_map(|(r, i, to)| Step::Move(r, i, to)),
                1 => (0..2usize, item).prop_map(|(r, i)| Step::Remove(r, i)),
                3 => any::<bool>().prop_map(Step::Link),
            ],
            0..40,
        )
    }

    /// Fixed seed, so that every run checks the same cases.
    fn config() -> ProptestConfig {
        ProptestConfig {
            cases: 400,
            rng_seed: RngSeed::Fixed(20_251),
            failure_persistence: None,
            ..ProptestConfig::default()
        }
    }

    fn order(list: &TwoRegionList, region: usize) -> Vec<String> {
        let items = list.regions[region].replica.visible_items();
        items.into_iter().map(|item| item.value).collect()
    }

    /// Applies a step. Returns `None` when the region no longer has the item.
    fn apply(list: &mut TwoRegionList, step: &Step) -> Option<WriteOutcome> {
        match *step {
            Step::Link(connected) => {
                list.set_connected(connected);
                None
            }
            Step::Move(region, item, index) => {
                let present = order(list, region);
                let name = INITIAL_ITEMS[item];
                present.iter().any(|other| other == name).then(|| {
                    let index = index.min(present.len() - 1);
                    list.write(region, |r| r.move_to_index(&ItemId::new(name), index))
                        .unwrap()
                })
            }
            Step::Remove(region, item) => {
                let name = INITIAL_ITEMS[item];
                order(list, region)
                    .iter()
                    .any(|other| other == name)
                    .then(|| {
                        list.write(region, |r| r.delete(&ItemId::new(name)))
                            .unwrap()
                    })
            }
        }
    }

    proptest! {
        #![proptest_config(config())]

        /// Two plain lists say what a single leader must produce.
        #[test]
        fn one_leader_matches_a_plain_list(steps in steps()) {
            let mut list = TwoRegionList::with_rule(WriteRule::Leader).unwrap();
            let mut leader: Vec<&str> = INITIAL_ITEMS.to_vec();
            let mut follower = leader.clone();
            let mut connected = true;
            for step in &steps {
                // While the link is cut, the follower may still show what the leader removed.
                let outcome = apply(&mut list, step);
                let (region, item) = match *step {
                    Step::Link(link) => {
                        connected = link;
                        (LEADER, None)
                    }
                    Step::Move(region, item, _) | Step::Remove(region, item) => (region, Some(item)),
                };
                let reachable = connected || region == LEADER;
                if let Some(item) = item.map(|item| INITIAL_ITEMS[item]) {
                    let shown = if region == LEADER { &leader } else { &follower };
                    let expected = shown.contains(&item).then_some(if reachable {
                        WriteOutcome::Accepted
                    } else {
                        WriteOutcome::LeaderUnreachable
                    });
                    prop_assert_eq!(outcome, expected);
                    if expected == Some(WriteOutcome::Accepted) {
                        leader.retain(|other| *other != item);
                        if let Step::Move(_, _, index) = *step {
                            leader.insert(index.min(leader.len()), item);
                        }
                    }
                }
                if connected {
                    follower.clone_from(&leader);
                }
                prop_assert_eq!(&order(&list, 0), &leader);
                prop_assert_eq!(&order(&list, 1), &follower);
            }
        }

        #[test]
        fn two_writers_agree_whenever_the_link_works(steps in steps()) {
            let mut list = TwoRegionList::with_rule(WriteRule::EveryRegion).unwrap();
            let mut removed = Vec::new();
            for step in &steps {
                let outcome = apply(&mut list, step);
                prop_assert_ne!(outcome, Some(WriteOutcome::LeaderUnreachable));
                if let (Step::Remove(_, item), Some(_)) = (step, outcome) {
                    removed.push(INITIAL_ITEMS[*item]);
                }
                if list.connected {
                    prop_assert!(list.same_state());
                    prop_assert_eq!(order(&list, 0), order(&list, 1));
                }
            }
            list.set_connected(true);
            prop_assert!(list.same_state());
            // No item appears twice, and only a removed one may be missing. A later move in the
            // other region can bring a removed item back, as `crdt-lab` documents.
            for item in INITIAL_ITEMS {
                let copies = order(&list, 0).iter().filter(|shown| *shown == item).count();
                prop_assert!(copies == 1 || (copies == 0 && removed.contains(&item)));
            }
        }
    }
}
