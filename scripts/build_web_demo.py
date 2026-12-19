#!/usr/bin/env python
"""
Build the example projects used by the website demo.

Runs the same pipeline the GUI runs, with the app's own functions, and lays
each project out exactly like the GUI does (input.chk, clusters.json,
active_space/, cmf/cmf.out, export/export.out ...):

    PySCF SCF  ->  SPADE active space  ->  CMF (Newton)  ->  TPSCI + PT2 (with <S^2>)

Systems (see SYSTEMS below):
    h6    H6 chain, STO-3G, 3 H2 clusters (FCI reference)
    h12   H12 chain, STO-3G, 6 H2 clusters (FCI reference)
    cr2o  [(NH3)5Cr-O-Cr(NH3)5]4+, def2-SVP, high-spin ROHF; Cr 3d clusters,
          spin-adapted TPSCI for the low-spin ladder

Then package them for the website with:

    python scripts/package_web_demo.py

Each stage writes its outputs as soon as it finishes and Julia output is
streamed line by line to cmf/cmf.out and export/export.out, so a killed run
keeps everything up to that point.

Usage:
    python scripts/build_web_demo.py SYSTEM [--project DIR] [--julia-project PATH]
                                     [--scf-chk FILE] [--threads N]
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
sys.path.insert(0, str(REPO / "scripts"))

from asbuilder import config  # noqa: E402
from asbuilder.active_space.localize_integrals import build_active_space  # noqa: E402
from asbuilder.cluster.state import ClusterSet  # noqa: E402
from asbuilder.io.chk_to_molden import load_chk, write_molden  # noqa: E402
from asbuilder.io.run_scf import run_scf  # noqa: E402
from asbuilder.julia_bridge.runner import run_julia_streaming, write_driver  # noqa: E402

from demo_geometries import cr2o_ammine, h_chain  # noqa: E402


SYSTEMS = {
    "h6": dict(
        xyz=lambda: h_chain(6, 1.8), basis="sto-3g", method="RHF", charge=0, spin=0,
        clusters=[("H1H2", [0, 1], []), ("H3H4", [2, 3], []), ("H5H6", [4, 5], [])],
        fci=True, nroots=1, spin_adapt=False, auto_flip=False, delta_elec=3, max_roots=20,
        thresh_cipsi="1e-3", thresh_foi="1e-4",
    ),
    "h12": dict(
        xyz=lambda: h_chain(12, 1.8), basis="sto-3g", method="RHF", charge=0, spin=0,
        clusters=[(f"H{2 * i + 1}H{2 * i + 2}", [2 * i, 2 * i + 1], []) for i in range(6)],
        fci=True, nroots=1, spin_adapt=False, auto_flip=False, delta_elec=3, max_roots=20,
        thresh_cipsi="1e-4", thresh_foi="1e-5",
    ),
    "cr2o": dict(
        xyz=cr2o_ammine, basis="def2-svp", method="ROHF", charge=4, spin=6,
        density_fit=True, newton=True,
        clusters=[("CrA_3d", [0], ["3d"]), ("CrB_3d", [2], ["3d"])],
        fci=False, nroots=4, spin_adapt=True, auto_flip=True, delta_elec=2, max_roots=40,
        thresh_cipsi="1e-4", thresh_foi="1e-5",
    ),
}


def stream_julia(script: Path, project: Path, log_path: Path, threads: int) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "w") as log:
        for line in run_julia_streaming(script, project, threads=threads, check_version=False):
            print(line, flush=True)
            log.write(line + "\n")
            log.flush()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("system", choices=sorted(SYSTEMS))
    ap.add_argument("--project", type=Path, default=None)
    ap.add_argument("--julia-project", type=Path, default=config.julia_project())
    ap.add_argument("--scf-chk", type=Path, default=None, help="reuse a finished SCF checkpoint")
    ap.add_argument("--threads", type=int, default=1)
    args = ap.parse_args()
    if args.julia_project is None:
        sys.exit("No TPSChem.jl project configured; pass --julia-project")
    spec = SYSTEMS[args.system]

    proj: Path = args.project or (REPO / "build" / f"{args.system}_demo.qcproj")
    if proj.exists():
        shutil.rmtree(proj)
    proj.mkdir(parents=True)

    # ---------------------------------------------------------- 1. SCF
    if args.scf_chk is not None:
        shutil.copy(args.scf_chk, proj / "input.chk")
        chk = load_chk(proj / "input.chk")
    else:
        with open(proj / "input.log", "w") as log, contextlib.redirect_stdout(log):
            scf = run_scf(
                spec["xyz"](), spec["basis"], method=spec["method"], charge=spec["charge"],
                spin=spec["spin"], chk_path=proj / "input.chk", verbose=4,
                density_fit=spec.get("density_fit", False), newton=spec.get("newton", False),
            )
        print(f"[scf] E({spec['method']}) = {scf.e_tot:.10f}  converged={scf.converged}")
        chk = load_chk(scf.chk_path)
    write_molden(chk, proj / "orbitals.molden")

    if spec["fci"]:
        # FCI reference (cheap for these small chains) so the page can quote real errors.
        from pyscf import fci, scf as pyscf_scf
        mf = pyscf_scf.RHF(chk.mol)
        mf.mo_coeff, mf.mo_occ, mf.mo_energy, mf.e_tot = chk.mo_coeff, chk.mo_occ, chk.mo_energy, chk.e_tot
        e_fci = float(fci.FCI(mf).kernel()[0])
        (proj / "reference.json").write_text(json.dumps({"fci_e_tot": e_fci}, indent=2))
        print(f"[fci] E(FCI) = {e_fci:.10f}")

    # ---------------------------------------------------------- 2. Active space (SPADE)
    clusters = ClusterSet()
    for name, atoms, ao_types in spec["clusters"]:
        c = clusters.add_cluster(name=name)
        c.atom_indices = list(atoms)
        c.ao_types = list(ao_types)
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
    stream_julia(drv, args.julia_project, cmf_dir / "cmf.out", args.threads)

    # ---------------------------------------------------------- 4. TPSCI + PT2
    exp_dir = proj / "export"
    ctx = dict(
        cmf_result_path=str(cmf_dir / "cmf_result.jld2"), output_dir=str(exp_dir),
        max_roots=spec["max_roots"], nroots=spec["nroots"], thresh_foi=spec["thresh_foi"],
        delta_elec=spec["delta_elec"], flip_clusters=[], verbose=1, compute_s2=True,
        spin_adapt=spec["spin_adapt"], add_spin_fock=spec["spin_adapt"],
        auto_flip=spec["auto_flip"], thresh_cipsi=spec["thresh_cipsi"],
    )
    drv = write_driver("driver_tpsci.jl.j2", ctx, exp_dir / "driver_tpsci_gs.jl")
    stream_julia(drv, args.julia_project, exp_dir / "export.out", args.threads)

    print(f"\nproject ready: {proj}")


if __name__ == "__main__":
    main()
