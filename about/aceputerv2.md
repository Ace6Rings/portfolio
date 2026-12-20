## What is this project?

This is a much more robust version of Aceputer (v1). I implemented what I had learned from Aceputer and improved upon the capabilities of the CPU.

This is a 16 bit CPU with a 32 bit wide ISA. The datapath is only 16 bits wide because of space constraints on the physical chip itself.

Most notably, I collaborated with Johnny Chen, a great member of Stuy CEC, to optimize both of our designs for space (reduced tile usage by 25% for his individual chip). Because there were not enough space and there is a hard limit on the number of large projects due to how the TinyTapeout multiplexer work, we optimized both of our designs so that it shares a 4x4 tile space.

We did that by multiplexing our projects together. I implemented a top level module that instantiates both of our top level modules (top level as in that would've been the top level module if our chips are standalone) and a shared SRAM wrapper.

By multiplexing our chips together, it will be as if our chips are standalone. And by sharing a SRAM wrapper, we are able to cut the space that SRAM would've taken up if our chips are standalone by 50%.

My contributions:

- optimized Johnny's config files so that he can focus on changing how his design works.
- Designed the top level module to multiplex our projects together.
- Combined our sram wrappers together so that how our CPU interacts with the SRAM wrapper stays the same.
- Optimized configs so that the GDS passes.

See the repository [here](https://github.com/Ace6Rings/combined-chip).

The GDS viewer you are seeing right now is our combined chip, not my standalone chip.

## Why did I make this?

I wanted to improve upon my design. I thought that I can make my old design better, and make my design capable of more things rather than just simple math. I also realized that my old design lacks a lot of features, like handling multiplication and division, having proper flags, etc.

And most importantly, I thought it would be fun to make a new CPU.

## What'd I improve?

I modularized a lot of my code. I made a control unit, alu, sram wrapper, qspi (but improved), cordic accelerator, and the CPU "core."

I added proper flags and conditions for jumping and branching so that it is easier to program this CPU.

If you are interested in how those modules work, and why I separated them, then go to my [project documentation](#report/aceputerv2).

## What'd I learn?

### Standalone chip

Switching from a simple CPU to one that has much more going on makes things a lot more complicated.
To handle this, I thought about how abstracting my modules and thinking about systems in a vacuum (and then connecting them together on a higher level module) makes things much easier.
I learned about how a CORDIC accelerator works, and reinforced my knowledge in stuff like optimizing how I use combinational and procedural logic to do things more efficiently.

### Combined chip

For the standalone chip, that would mostly be it. But for the combined chip, things took a lot more effort as it is new and frustrating to get right.

I needed to combine my chip with someone else's so that my chip can get onto the shared chip to be manufactured. It was very frustrating and time consuming to optimize the combined chip design so that the GDS passes.

I started with just hoping that the config would work, but I realized that congestion (especially on metal 3) were holding up the routing and will ultimately fail. I disabled allow congestion and optimized the routability of the design so that there would be no congestion at all. The GDS passed, but the precheck didn't. I struggled to figure out why, and I started to look at my previous designs and my friends' designs to see how I can fix these errors. Eventually, I found out that the precheck failed due to SRAM placements. I already suspected that due to past experience with my design and my friends' experiences, but figuring out the exact placements were tedious.

Because the GitHub workflow takes very long, I ran everything locally so that I can get it done 2-3x faster.

![GitHub commit history for Ace6Rings/combined-chip](public/assets/aceputerv2/combined-chip-commits.png)

You can see what I did in my [GitHub commit history](https://github.com/Ace6Rings/combined-chip/commits/main/).

## conclusion

In hindsight, it was fun designing both of my CPUs and figuring out how to optimize my designs. Although it was stressful to meet a deadline and frustrating when nothing worked, I would still choose to design this CPU.

See my [project documentation](#report/aceputerv2) for more details.
