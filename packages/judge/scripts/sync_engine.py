#!/usr/bin/env python3
"""Copy the judge's engine from model/ (the source of truth) into the package, so `pip install` carries it.

Run after changing model/flow_data.py, flow_eval.py, pawtom_model.py or export_benchmark.py:
    python3 packages/judge/scripts/sync_engine.py
"""
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "..", "..", "..", "model")
ENGINE = os.path.join(HERE, "..", "pawtom_judge", "engine")
FILES = ["flow_data.py", "flow_eval.py", "pawtom_model.py", "export_benchmark.py"]

os.makedirs(ENGINE, exist_ok=True)
for f in FILES:
    shutil.copyfile(os.path.join(MODEL, f), os.path.join(ENGINE, f))
open(os.path.join(ENGINE, "__init__.py"), "w").write(
    '"""The judge engine, copied from model/ by scripts/sync_engine.py. Do not edit here."""\n')
print(f"synced {len(FILES)} files")
