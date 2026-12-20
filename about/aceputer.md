## What is this project?

Aceputer is a simple 8 bit cpu with a 16 bit ISA. It is quite minimalist and limited due to the amount of instructions it has. This is meant to be a learning project.

This is designed for Hackclub ASIC and developed with friends from Stuy CEC.

Due to space constraints, this project was unable to be put on the final shuttle to be manufactured in Q2 of 2027.

## Why did I make this?

I wanted to explore more about electrical (and now computer) engineering. I've seen many projects online involving electronics, and I've designed some PCBs of my own as well. But many of these projects were heavily abstracted and I didn't actually understand how the MCUs and ICs I've been using fundamentally works.

This is why I made Aceputer.

## What'd I learn?

I began this project with practically no programming knowledge at all, outside of guided assignments from school. So learning programming best practices, syntax, and also just general stuff were a big challenge in beginning this project.

I started with doing some exercises on [HDLbits](https://hdlbits.01xz.net/wiki/Main_Page). That helped me learn the syntax and how Verilog (and to some extent how cpus should work) works. But that doesn't mean that I will suddenly know how to design a CPU just from doing some HDLbits exercises. With the deadline to submit for the ASIC shuttle for Hackclub asic, I had to start designing my CPU without completing most of the relevant stuff on HDLbits.

To be honest, I didn't really know what I was doing in the beginning. There were just too many things that I needed to do, and I wasn't completely sure of what is there to do in the first place.

What I've found to be incredibly useful is how someone can divide up software and have each section interact with each other without caring for how it is actually implemented (in this case, it would be modules). Designing these sections of code in a vacuum makes things much simpler. I didn't have much experience with this as PCB design is different in the sense of how I actually have to care about how a section of a PCB is designed (space, emi, etc.). I believe that thinking about code, especially when you're designing a CPU, in a more abstracted sense would make things much easier to handle.

### General design

In the beginning of my design process, I made everything in one module (you can see this at commit [`f01940ff3ba83dc13dad1a31a4476f1ec5a0cfa0`](https://github.com/Ace6Rings/Aceputer/commit/f01940ff3ba83dc13dad1a31a4476f1ec5a0cfa0)). It worked out fine as the CPU is fundamentally simple and there really isn't much going on. When I tried adding more stuff to it (like QSPI), the design was too messy and convoluted to realistically scale up and reuse. I attempted to split up the code into 3 modules, and even that took a lot of time.

So when you are designing a project, even if it seems very simple, taking the extra time to make everything modular, would save you a lot of time in the future.

### Challenges

For this project, the GDS workflow passed smoothly. Besides the challenges already mentioned before, there really isn't much to talk about for optimizing my CPU so that the GDS passes.

## Conclusion

[placeholder for now]

Look at [project documentation](#report/aceputer) for more technical stuff
