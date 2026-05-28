use sp1_build::build_program;

fn main() {
    // Builds the SP1 zkVM program into an ELF at ../compliance-circuit/elf/.
    build_program("../compliance-circuit");
}
