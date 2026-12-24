from flask import Blueprint, request, jsonify
from app.controllers.policy_controllers import (
    handle_simulation,
    handle_simulation_with_rag,
    handle_pdf_upload,
    handle_history,
    handle_health,
    handle_orchestrated_analysis,
    handle_delete_policy,
    handle_improve_policy,
    handle_overview_stats,
)
from app.controllers.stream_controller import stream_simulation

policy_bp = Blueprint("policy", __name__)


@policy_bp.route("/simulate", methods=["POST"])
def simulate():
    result, status = handle_simulation(request.get_json(silent=True) or {})
    return jsonify(result), status


@policy_bp.route("/simulate-stream", methods=["POST"])
def simulate_stream():
    """Fast SSE streaming simulation that emits each section as it finishes."""
    return stream_simulation(request.get_json(silent=True) or {})


@policy_bp.route("/simulate-advanced", methods=["POST"])
def simulate_advanced():
    """RAG-enhanced simulation with:
    - Financial forecasting
    - Demographic segmentation
    - Future projections
    - Historical comparison
    """
    result, status = handle_simulation_with_rag(request.get_json(silent=True) or {})
    return jsonify(result), status


@policy_bp.route("/analyze-with-agents", methods=["POST"])
def analyze_with_agents():
    """Orchestrated analysis using RAG + all AI agents."""
    result, status = handle_orchestrated_analysis(request.get_json(silent=True) or {})
    return jsonify(result), status


@policy_bp.route("/policy-upload", methods=["POST"])
def upload():
    file = request.files.get("file")
    result, status = handle_pdf_upload(file)
    return jsonify(result), status


@policy_bp.route("/history", methods=["GET"])
def history():
    result, status = handle_history()
    return jsonify(result), status


@policy_bp.route("/history/<policy_id>", methods=["DELETE"])
def delete_policy(policy_id):
    result, status = handle_delete_policy(policy_id)
    return jsonify(result), status


@policy_bp.route("/improve", methods=["POST"])
def improve():
    """Generate an improved version of a policy and compare impacts"""
    result, status = handle_improve_policy(request.get_json(silent=True) or {})
    return jsonify(result), status


@policy_bp.route("/overview-stats", methods=["GET"])
def overview_stats():
    """Real-time KPI metrics aggregated from MongoDB and local RAG store."""
    result, status = handle_overview_stats()
    return jsonify(result), status


@policy_bp.route("/health", methods=["GET"])
def health():
    result, status = handle_health()
    return jsonify(result), status
