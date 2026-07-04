#!/usr/bin/env python
"""
Build the H6 / STO-3G example project used by the website demo.

Runs the same pipeline the GUI runs, with the app's own functions, and lays
the project out exactly like the GUI does (input.chk, clusters.json,
active_space/, cmf/cmf.out, export/export.out ...):

    PySCF RHF  ->  SPADE active space (3 H2 fragments)  ->  CMF (Newton)
               ->  TPSCI + PT2 (with <S^2>)

Then package it for the website with:

    python scripts/package_web_demo.py build/h6_demo.qcproj --slug h6 ...

Each stage writes its outputs as soon as it finishes and Julia output is
streamed line by line to cmf/cmf.out and export/export.out, so a killed run
keeps everything up to that point.

Usage:
    python scripts/build_web_demo.py [--project DIR] [--julia-project PATH]
"""

from __future__ import annotations

import argparse
import contextlib
import json
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))

from asbuilder import config  # noqa: E402
from asbuilder.active_space.localize_integrals import build_active_space  # noqa: E402
from asbuilder.cluster.state import ClusterSet  # noqa: E402
from asbuilder.io.chk_to_molden import load_chk, write_molden  # noqa: E402
from asbuilder.io.run_scf import run_scf  # noqa: E402
from asbuilder.julia_bridge.runner import run_julia_streaming, write_driver  # noqa: E402

BOND = 1.8          # Angstrom, H-H spacing along z
N_H = 6
BASIS = "sto-3g"
FRAGMENTS = [(0, 1), (2, 3), (4, 5)]   # 0-based atom indices per cluster (H2 units)


def stream_julia(script: Path, project: Path, log_path: Path) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "w") as log:
        for line in run_julia_streaming(script, project, threads=1, check_version=False):
            print(line, flush=True)
            log.write(line + "\n")
            log.flush()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", type=Path, default=REPO / "build" / "h6_demo.qcproj")
    ap.add_argument("--julia-project", type=Path, default=config.julia_project())
    args = ap.parse_args()
    if args.julia_project is None:
        sys.exit("No TPSChem.jl project configured; pass --julia-project")

    proj: Path = args.project
    if proj.exists():
        shutil.rmtree(proj)
    proj.mkdir(parents=True)

    # ---------------------------------------------------------- 1. SCF
    xyz = "\n".join(f"H 0.0 0.0 {i * BOND:.4f}" for i in range(N_H))
    with open(proj / "input.log", "w") as log, contextlib.redirect_stdout(log):
        scf = run_scf(xyz, BASIS, method="RHF", chk_path=proj / "input.chk", verbose=4)
    print(f"[scf] E(RHF) = {scf.e_tot:.10f}  converged={scf.converged}")
    chk = load_chk(scf.chk_path)
    write_molden(chk, proj / "orbitals.molden")

    # FCI reference (cheap for 6 orbitals) so the page can quote real errors.
    from pyscf import fci, scf as pyscf_scf
    mf = pyscf_scf.RHF(chk.mol)
    mf.mo_coeff, mf.mo_occ, mf.mo_energy, mf.e_tot = chk.mo_coeff, chk.mo_occ, chk.mo_energy, chk.e_tot
    e_fci = float(fci.FCI(mf).kernel()[0])
    (proj / "reference.json").write_text(json.dumps({"fci_e_tot": e_fci}, indent=2))
    print(f"[fci] E(FCI) = {e_fci:.10f}")

    # ---------------------------------------------------------- 2. Active space (SPADE)
    clusters = ClusterSet()
    for atoms in FRAGMENTS:
        c = clusters.add_cluster(name=f"H{atoms[0] + 1}H{atoms[1] + 1}")
        c.atom_indices = list(atoms)
    asd = proj / "active_space"
    asd.mkdir()
    build_active_space(
        chk.mol, chk.mo_coeff, chk.mo_occ, None, chk.mol.intor("int1e_ovlp"),
        clusters.clusters, output_dir=asd, mode="spade",
    )
    clusters.save(proj)

    # ---------------------------------------------------------- 3. CMF (Newton)
    cmf_dir = proj / "cmf"
    ctx = dict(
        h0_path=str(asd / "h0.npy"), h1_path=str(asd / "h1.npy"), h2_path=str(asd / "h2.npy"),
        clusters_literal=clusters.as_mocluster_literal(),
        init_fspace_literal=clusters.as_init_fspace_literal(),
        ansatze_literal=clusters.as_ansatze_literal(),
        output_dir=str(cmf_dir), use_newton=True, method="bfgs",
        max_iter_oo=400, gconv="1e-8", tol_oo="1e-8", tol_d1="1e-9", tol_ci="1e-11",
        zero_intra_rots="false", sequential="true", verbose=4,
    )
    drv = write_driver("driver_cmf.jl.j2", ctx, cmf_dir / "driver_cmf.jl")
    stream_julia(drv, args.julia_project, cmf_dir / "cmf.out")

    # ---------------------------------------------------------- 4. TPSCI + PT2
    exp_dir = proj / "export"
    ctx = dict(
        cmf_result_path=str(cmf_dir / "cmf_result.jld2"), output_dir=str(exp_dir),
        max_roots=20, nroots=1, thresh_foi="1e-4", delta_elec=3, flip_clusters=[],
        verbose=1, compute_s2=True,
        spin_adapt=False, add_spin_fock=False, auto_flip=False, thresh_cipsi="1e-3",
    )
    drv = write_driver("driver_tpsci.jl.j2", ctx, exp_dir / "driver_tpsci_gs.jl")
    stream_julia(drv, args.julia_project, exp_dir / "export.out")

    print(f"\nproject ready: {proj}")


if __name__ == "__main__":
    main()
