# AceputerV2

16 bit cpu 32 bit wide ISA with CORDIC Accelerator.

2026 · [GitHub Repository](https://github.com/Ace6Rings/AceputerV2)

![](https://github.com/Ace6Rings/AceputerV2/workflows/gds/badge.svg) ![](https://github.com/Ace6Rings/AceputerV2/workflows/docs/badge.svg) ![](https://github.com/Ace6Rings/AceputerV2/workflows/test/badge.svg) ![](https://github.com/Ace6Rings/AceputerV2/workflows/fpga/badge.svg)

## INTRODUCTION

#### WHAT IS THIS PROJECT?

AceputerV2 is a direct upgrade from AceputerV1. It features a 32 bit wide ISA, and specifically built to include accelerators like a CORDIC accelerator. Overall, the code quality is higher and split into more modules, which can be used in future cpus.

Essentially, this CPU will be the foundation of more specialized projects that I may do in verilog.

## SPECS

This CPU uses a SRAM macro, the [repository](https://github.com/RTimothyEdwards/gf180mcu_ocd_ip_sram/tree/d41c7447d34d0c298158094378c8268560941724) is/will also be linked in the resources tab.

It has 256 cells, and each cell is a byte long.

This CPU has a 32 bit wide instruction and 16 bit datapath. This CPU focuses on modularity (unlike v1) and is generally an improvement in every respect compared to v1.

#### Features

CORDIC Accelerator capable of performing trig functions, multiplication, and division in 16 cycles, and polar conversion in 32 cycles.

QSPI programming

16 general purpose registers

1KB of RAM

### Instruction Format (32-bit)

`[31:30]` **OPCODE** | `[29:26]` **SUB_OPCODE** | `[25:22]` **RD / COND** | `[21:18]` **RS1** | `[17:14]` **RS2** | `[13:0]` **IMM14**

- **Register File:** 16 × 16-bit registers (`R0`–`R15`), where `R0` is hardwired to `0` (read-only).
- **Immediate Extension:** `imm16 = {2'b00, instruction[13:0]}` (14-bit unsigned, zero-extended to 16 bits).
- **Flags (`{V, C, N, Z}`):** Updated by `OP_ALU` (`2'b01`) and `OP_ALUI` (`2'b10`) instructions.

### OPCODES

#### Control / Memory / I/O (`OPCODE [31:30] = 2'b00`)

| Instruction | OPCODE | SUB | RD/COND | RS1 | RS2 | DATA / ADDRESS / NOTES |
| --- | --- | --- | --- | --- | --- | --- |
| NOP | `2'b00` | `4'h0` | NONE | NONE | NONE | No operation |
| LDI | `2'b00` | `4'h1` | `[25:22]` | NONE | NONE | `[13:0]` (`R[rd] = imm16`) |
| LOAD | `2'b00` | `4'h2` | `[25:22]` | `[21:18]` | NONE | `[13:0]` (`R[rd] = SRAM16[R[rs1]+imm14]`) |
| STORE | `2'b00` | `4'h3` | NONE | `[21:18]` | `[17:14]` | `[13:0]` (`SRAM16[R[rs1]+imm14] = R[rs2]`) |
| BRANCH | `2'b00` | `4'h4` | `[25:22]` (COND) | NONE | NONE | `[13:0]` (14-bit absolute target PC) |
| JAL | `2'b00` | `4'h5` | `[25:22]` | NONE | NONE | `[13:0]` (`R[rd]=PC+1; PC=PC+imm16`) |
| JALR | `2'b00` | `4'h6` | `[25:22]` | `[21:18]` | NONE | `[13:0]` (`R[rd]=PC+1; PC=R[rs1]+imm16`) |
| HALT | `2'b00` | `4'h7` | NONE | NONE | NONE | Halt CPU |
| OUT | `2'b00` | `4'h8` | NONE | `[21:18]` | `[17:14]` | QSPI TX `{R[rs2], R[rs1]}` (32-bit) |
| MOV | `2'b00` | `4'h9` | `[25:22]` | `[21:18]` | NONE | NONE (`R[rd] = R[rs1]`) |

#### ALU (`OPCODE [31:30] = 2'b01`) & ALUI (`OPCODE [31:30] = 2'b10`)

- **`OP_ALU` (`2'b01`):** `val2 = R[rs2]` (`[17:14]`), `IMM = NONE`
- **`OP_ALUI` (`2'b10`):** `val2 = {2'b00, imm14}` (`[13:0]`), `RS2 = NONE`

| Instruction | SUB | RD | RS1 | Operand B (`OP_ALU` / `OP_ALUI`) | Operation (`val1 = R[rs1]`) |
| --- | --- | --- | --- | --- | --- |
| ADD | `4'h0` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 + val2` |
| ADC | `4'h1` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 + val2 + C` |
| SUB | `4'h2` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 - val2` |
| CMP | `4'h3` | NONE | `[21:18]` | `[17:14]` / `[13:0]` | Flags only (`val1 - val2`) |
| AND | `4'h4` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 & val2` |
| OR | `4'h5` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 \| val2` |
| XOR | `4'h6` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 ^ val2` |
| NOT | `4'h7` | `[25:22]` | `[21:18]` | NONE | `R[rd] = ~val1` |
| SHL | `4'h8` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 << val2` |
| SHR | `4'h9` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = val1 >> val2` |
| ASR | `4'hA` | `[25:22]` | `[21:18]` | `[17:14]` / `[13:0]` | `R[rd] = $signed(val1) >>> val2` |

Note: `OPCODE = 2'b11` is reserved for `OP_ACCEL`

#### Branch Condition Codes (`COND [25:22]` for `BRANCH`)

| Code | Mnemonic | Condition | Code | Mnemonic | Condition |
| --- | --- | --- | --- | --- | --- |
| `4'h0` | EQ | `Z == 1` | `4'h8` | HI | `C == 1 && Z == 0` |
| `4'h1` | NE | `Z == 0` | `4'h9` | LS | `C == 0 \|\| Z == 1` |
| `4'h2` | CS | `C == 1` | `4'hA` | LT | `(N ^ V) == 1` |
| `4'h3` | CC | `C == 0` | `4'hB` | GE | `(N ^ V) == 0` |
| `4'h4` | MI | `N == 1` | `4'hC` | GT | `Z == 0 && (N ^ V) == 0` |
| `4'h5` | PL | `N == 0` | `4'hD` | LE | `Z == 1 \|\| (N ^ V) == 1` |
| `4'h6` | VS | `V == 1` | `4'hE` | AL | Always |
| `4'h7` | VC | `V == 0` |  |  |  |

You may notice that there is a clear difference between V1 and V2. In V2, the opcodes are really 6 bits long. The first 2 bits are "catagory bits" which is just there for organization purposes. The subsequent 4 bits is the subopcode, which tells either the alu or the core to do stuff. You can see what it exactly does from the md thingy above.

## Modules

### Top Module

The top module is "project.v" under the source folder.

There isn't much to say about the top module. It connects all its submodules together, and also handles the programming.

### Core16

This module is responsible for state transitioning for the entire cpu (mostly).

The instruction is decoded in the control unit, and basic operations are done in "alu.v"

All operations in the CPU are done by flags. The control unit raises flags, and all modules (that does computation) uses those flags to perform operations. This means that it is independent of the instruction itself, which helps with modularization.

#### Control Unit

This is where the instruction is decoded. Everything is combinational, so there are no states.

#### ALU

Basic operations (like add, subtract, etc.) are done here, and it is also controlled by flags. It is important to note that the ALU will always compute some value, it is up to Core16 to decide if it wants those values.

#### Cordic Accelerator

This is where more advanced operations are done. Likewise, it is also controlled by flags from the control unit. Currently, it only supports linear and circular modes. Hyperbolic mode will be added later in the interest of time (I needed to meet a deadline)

### QSPI

This is where the CPU inputs and outputs stuff. There is nothing else to say here.

### SRAM Wrapper

This is where it combines all four sram instances into one module, and it is responsible to concatenate its outputs for both reading the instructions and also store/load program values.

## Waveforms

Some cool waveforms to look at

![Screenshot 2026-12-11 232954](https://github.com/user-attachments/assets/b6d93a97-0ad6-43bd-9fee-60b3a6887f5c)

This shows that QSPI is working.

![Screenshot 2026-12-11 233056](https://github.com/user-attachments/assets/19ac6e92-af9d-4ec6-b370-85ddced154bc)

Some alu operations.

![Screenshot 2026-12-11 233346](https://github.com/user-attachments/assets/9f50f1c0-7925-46f9-bb4c-4dfbd2842aac)

The cordic accelerator working. You can see that en is on for 1 cycle, it waits for 16 cycles, then out is held high and theres an output.

## Test

Like v1, there is a big helper code thingy. I derived some of the code from there and added stuff that is relevant to this cpu.

#### Storing and outputting

![Screenshot 2026-12-11 230401](https://github.com/user-attachments/assets/5d1100fd-1724-4479-9926-25fec22e803b)

#### Branching

![Screenshot 2026-12-11 230411](https://github.com/user-attachments/assets/70787ee9-dee7-4ed5-a76a-8908845091e5)

#### Memory testing

![Screenshot 2026-12-11 230423](https://github.com/user-attachments/assets/577dfa10-abbe-4023-83da-e7fa59f696de)

The entire code is too big to show since the repl window is very small. But the test cases do work.

#### Cordic (trig)

![Screenshot 2026-12-11 230436](https://github.com/user-attachments/assets/9c6d83aa-1915-43dd-84aa-8c30e523782b)

#### Cordic (linear)

![Screenshot 2026-12-11 230445](https://github.com/user-attachments/assets/851f9c24-86df-477b-9f84-22182cbbd798)

Same thing as memory testing, but it does work correctly.

## Future developments

Optimize silicon space

Add hyperbolic capabilities to the Cordic Accelerator

Maybe add a gpu?
