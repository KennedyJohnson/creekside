// Ember Hollow
export default ({ follow, cross, bearSit, wait, until, go, hop, use, attack, stop, gateOpen, P, B, T }) => {
  const has = (art) => B.L.items.some((i) => i.art === art && (i.carrier || i.done));
  const intact = (x0, x1, y) => { for (let x = x0; x <= x1; x++) if (B.special.get(`${x},${y}`).broken) return false; return true; };
  const ride = (w, colTx, landTx) => {
    const c = P[w];
    B.hold[w].right = true; B.tap[w].jump = true; B.step(1);
    until(() => { B.hold[w].right = c.x + c.w / 2 < colTx * T + 8; return c.y < 8 * T; }, 6, `${w} up the fan`);
    stop(w);
    go({ [w]: landTx }, 5);
  };
  return [
    ["beetle + bone", () => {
      go({ otter: 9, fox: 7 });
      attack("otter", 1);
      go({ otter: 14, fox: 15 });
    }],
    ["switch blocks", () => {
      go({ otter: 18, fox: 19 }, 8);
      cross("fox", 22);                          // crumbly rocks to the first post
      use("otter");                              // blue on
      go({ fox: 28 }, 5);
      use("otter");                              // pink on
      go({ fox: 34 }, 5);
      cross("fox", 37);
      use("fox");                                // blue on, for the otter
      wait(1);
      until(() => intact(20, 21, 16), 8, "rocks back");
      cross("otter", 22);
      go({ otter: 28 }, 5);
      use("fox");                                // pink on
      go({ otter: 34 }, 5);
      cross("otter", 38);
    }],
    ["heavy crate + Bear", () => {
      go({ otter: 41, fox: 42 }, 6);
      B.hold.otter.right = B.hold.fox.right = true;
      until(() => B.L.blocks.find((k) => k.need === 2).x >= 52 * T - 1, 10, "heavy crate on the plate");
      stop("otter", "fox");
      bearSit("otter", 50);
      until(() => gateOpen("H"), 4, "gate H");
      go({ otter: 52, fox: 53 }, 8);             // over the crate
      go({ otter: 60, fox: 59 }, 8);
      follow("fox");
    }],
    ["ice over spikes", () => {
      go({ otter: 62, fox: 61 }, 6);
      for (const tx of [70, 76, 82]) { cross("fox", tx, [68, 74, 81]); cross("otter", tx - 1, [68, 74, 81]); }
      go({ otter: 87, fox: 86 }, 6);
    }],
    ["updraft + key", () => {
      go({ otter: 88, fox: 89 }, 5);
      ride("fox", 92, 96);
      ride("otter", 92, 94);
      until(() => has("KEY") && has("GOAT_KID"), 3, "key + goat kid");
      go({ otter: 99, fox: 99 }, 5);
      follow("fox");
    }],
    ["den", () => {
      go({ otter: 103, fox: 102 }, 6);
      until(() => B.friends >= 1, 3, "goat kid home");
      go({ otter: 133, fox: 132 }, 8);
      until(() => B.won, 3, "win");
    }],
  ];
};
